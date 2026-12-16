// SJ-Controller / SunjooAn. SPDX-License-Identifier: GPL-2.0-or-later
#include <obs-module.h>
#include "controller.hpp"

#include <mutex>
#include <cstring>
#include <algorithm>
#include <util/platform.h>
#include "picture-cache.hpp"

OBS_DECLARE_MODULE()
MODULE_EXPORT const char *obs_module_version(void) { return HYBRID_VERSION; }
MODULE_EXPORT uint32_t sunjoo_obs_link_contract(void) { return 2; }
MODULE_EXPORT const char *obs_module_name(void) { return "SJ-Controller"; }
MODULE_EXPORT const char *obs_module_description(void) { return "SJ-Controller clone-safe output / SunjooAn / " HYBRID_VERSION; }
MODULE_EXPORT const char *obs_module_author(void) { return "SunjooAn"; }

struct Output {
    obs_source_t *self;
    std::mutex mutex;
    obs_source_t *child = nullptr;
    bool frozen;
    bool continuing = false;
    float capturedTime = 0.0f;
    uint64_t capturedAt = 0;
    uint32_t duration = 300;
    PictureCache pictures;
};
static obs_source_t *duplicate_camera(obs_source_t *target, PictureCache *cache)
{
    if (obs_source_get_type(target) == OBS_SOURCE_TYPE_TRANSITION) {
        auto *active = obs_transition_get_active_source(target);
        auto *result = active ? duplicate_camera(active, cache) : nullptr;
        obs_source_release(active);
        return result;
    }
    auto *copy = cache ? cache->snapshot(target) : nullptr;
    if (!copy) copy = obs_source_duplicate(target, obs_source_get_name(target), true);
    if (copy && copy != target) {
        auto *meta = obs_source_get_private_settings(copy);
        auto *origin = obs_source_get_private_settings(target);
        const char *uuid = obs_data_get_string(origin, "camera_mix_hybrid_original_uuid");
        obs_data_set_string(meta, "camera_mix_hybrid_original_uuid", *uuid ? uuid : obs_source_get_uuid(target));
        obs_data_release(origin); obs_data_release(meta);
    }
    return copy;
}
static obs_source_t *active_fade(obs_source_t *source)
{
    if (!source) return nullptr;
    if (obs_source_get_type(source) == OBS_SOURCE_TYPE_TRANSITION &&
        !strcmp(obs_source_get_unversioned_id(source), "fade_transition")) return obs_source_get_ref(source);
    obs_source_t *result = nullptr;
    obs_source_enum_active_sources(source, [](obs_source_t *, obs_source_t *child, void *data) {
        auto **result = static_cast<obs_source_t **>(data);
        if (!*result && obs_source_get_type(child) == OBS_SOURCE_TYPE_TRANSITION &&
            !strcmp(obs_source_get_unversioned_id(child), "fade_transition")) *result = obs_source_get_ref(child);
    }, &result);
    return result;
}
static obs_source_t *copy_mix(Output *output, obs_source_t *source, PictureCache *cache)
{
    auto *fade = active_fade(source);
    if (!fade) return nullptr;
    auto *a = obs_transition_get_source(fade, OBS_TRANSITION_SOURCE_A);
    auto *b = obs_transition_get_source(fade, OBS_TRANSITION_SOURCE_B);
    const float time = obs_transition_get_time(fade);
    auto *checkA = obs_transition_get_source(fade, OBS_TRANSITION_SOURCE_A);
    auto *checkB = obs_transition_get_source(fade, OBS_TRANSITION_SOURCE_B);
    const bool stable = a && b && a != b && a == checkA && b == checkB && time >= 0.0f && time < 1.0f;
    obs_source_release(checkA); obs_source_release(checkB);
    obs_source_t *copy = nullptr;
    if (stable) {
        auto *copyA = duplicate_camera(a, cache);
        auto *copyB = duplicate_camera(b, cache);
        if (copyA && copyB) {
            copy = obs_source_create_private("fade_transition", "OBS Link Frozen MIX", nullptr);
            if (copy) {
                uint32_t width, height; obs_transition_get_size(fade, &width, &height);
                obs_transition_set_size(copy, width, height);
                obs_transition_set_alignment(copy, obs_transition_get_alignment(fade));
                obs_transition_set_scale_type(copy, obs_transition_get_scale_type(fade));
                obs_transition_set(copy, copyA);
                if (obs_transition_start(copy, OBS_TRANSITION_MODE_MANUAL, output->duration, copyB)) {
                    obs_transition_set_manual_torque(copy, 0.0f, 0.0f);
                    // OBS treats exactly zero as a manual-transition cancel.
                    obs_transition_set_manual_time(copy, std::max(time, 0.000001f));
                    output->continuing = true; output->capturedTime = time; output->capturedAt = os_gettime_ns();
                } else { obs_source_release(copy); copy = nullptr; }
            }
        }
        obs_source_release(copyA); obs_source_release(copyB);
    }
    obs_source_release(a); obs_source_release(b); obs_source_release(fade);
    return copy;
}
static obs_source_t *acquire(Output *output)
{
    std::lock_guard<std::mutex> lock(output->mutex);
    return obs_source_get_ref(output->child);
}
static void replace(Output *output, obs_source_t *child)
{
    {
        std::lock_guard<std::mutex> lock(output->mutex);
        if (child == output->child) { obs_source_release(child); return; }
    }
    if (child && (child == output->self || !obs_source_add_active_child(output->self, child))) {
        obs_source_release(child);
        return;
    }
    obs_source_t *old;
    {
        std::lock_guard<std::mutex> lock(output->mutex);
        old = output->child;
        output->child = child;
    }
    if (old) {
        obs_source_remove_active_child(output->self, old);
        obs_source_release(old);
    }
}
static void update(void *opaque, obs_data_t *settings)
{
    auto *output = static_cast<Output *>(opaque);
    if (output->frozen) return;
    replace(output, obs_get_source_by_uuid(obs_data_get_string(settings, "live_uuid")));
}
// Each returned pointer owns one reference. A copied PGM reads its own
// transition, never the mutable preview bank.
static void link_state(void *opaque, calldata_t *cd)
{
    auto *out = static_cast<Output *>(opaque);
    auto *child = acquire(out);
    if (!child) return;
    struct State { obs_source_t *a{}, *b{}; float time{}; } state;
    if (obs_source_get_type(child) == OBS_SOURCE_TYPE_TRANSITION) {
        obs_source_enum_active_sources(child, [](obs_source_t *parent, obs_source_t *camera, void *p) {
            auto &s = *static_cast<State *>(p);
            if (!s.a) {
                s.time = obs_transition_get_time(parent);
                s.a = obs_source_get_ref(camera);
            } else if (!s.b) s.b = obs_source_get_ref(camera);
        }, &state);
        obs_source_release(child);
    } else state.a = child;
    if (state.b && state.time >= 1.f) {
        obs_source_release(state.a); state.a = state.b; state.b = nullptr;
    } else if (state.b && state.time <= 0.f) {
        obs_source_release(state.b); state.b = nullptr;
    }
    calldata_set_ptr(cd, "a", state.a);
    calldata_set_ptr(cd, "b", state.b);
    calldata_set_float(cd, "progress", state.time);
    calldata_set_bool(cd, "frozen", out->frozen);
}
static void *create(obs_data_t *settings, obs_source_t *source)
{
    auto *output = new Output{source, {}, nullptr, obs_obj_is_private(source)};
    const auto duration = obs_data_get_int(settings, "mix_duration_ms");
    output->duration = duration > 0 ? uint32_t(std::clamp<int64_t>(duration, 50, 5000)) : 300;
    auto *live = obs_get_source_by_uuid(obs_data_get_string(settings, "live_uuid"));
    if (output->frozen) {
        auto *target = obs_get_source_by_uuid(obs_data_get_string(settings, "frozen_uuid"));
        if (!target) target = obs_get_source_by_uuid(obs_data_get_string(settings, "snapshot_uuid"));
        if (target) {
            auto *owner = obs_get_source_by_uuid(obs_data_get_string(settings, "sj_cache_owner"));
            auto *original = owner && !obs_obj_is_private(owner) &&
                !strcmp(obs_source_get_unversioned_id(owner), "camera_mix_hybrid_output")
                ? static_cast<Output *>(obs_obj_get_data(owner)) : nullptr;
            auto *cache = original ? &original->pictures : nullptr;
            auto *copy = copy_mix(output, *obs_data_get_string(settings, "frozen_uuid") ? target : live, cache);
            if (!copy) copy = duplicate_camera(target, cache);
            obs_source_release(owner);
            if (copy) {
                obs_data_set_string(settings, "frozen_uuid", obs_source_get_uuid(copy));
            }
            // create runs under OBS's source registry lock. Initial activation
            // is propagated by enum_active_sources when the parent is shown.
            // Do not recursively enumerate a composite child under that lock.
            output->child = copy;
            obs_source_release(target);
        }
        obs_source_release(live);
    } else output->child = live;
    proc_handler_add(obs_source_get_proc_handler(source),
        "void obs_link_state_v1(out ptr a, out ptr b, out float progress, out bool frozen)", link_state, output);
    if (!output->frozen)
        proc_handler_add(obs_source_get_proc_handler(source), "void sj_prepare_png(in string uuid)",
            [](void *ptr, calldata_t *cd) {
                auto *src = obs_get_source_by_uuid(calldata_string(cd, "uuid"));
                if (src) static_cast<Output *>(ptr)->pictures.snapshot(src, true);
                obs_source_release(src);
            }, output);
    return output;
}
static void tick(void *opaque, float)
{
    auto *output = static_cast<Output *>(opaque);
    if (!output->continuing) return;
    auto *child = acquire(output);
    const float progress = std::min(1.0f, output->capturedTime +
        float(double(os_gettime_ns() - output->capturedAt) / (double(output->duration) * 1000000.0)));
    if (child) obs_transition_set_manual_time(child, progress);
    if (progress >= 1.0f) output->continuing = false;
    obs_source_release(child);
}
static void destroy(void *opaque)
{
    auto *output = static_cast<Output *>(opaque);
    replace(output, nullptr);
    delete output;
}
static void render(void *opaque, gs_effect_t *)
{
    auto *source = acquire(static_cast<Output *>(opaque));
    if (source) obs_source_video_render(source);
    obs_source_release(source);
}
static uint32_t dimension(void *opaque, bool height)
{
    auto *source = acquire(static_cast<Output *>(opaque));
    auto value = height ? obs_source_get_height(source) : obs_source_get_width(source);
    obs_source_release(source);
    return value;
}
static void enumerate(void *opaque, obs_source_enum_proc_t callback, void *param)
{
    auto *output = static_cast<Output *>(opaque);
    auto *child = acquire(output);
    if (child) callback(output->self, child, param);
    obs_source_release(child);
}
static bool audio(void *opaque, uint64_t *timestamp, obs_source_audio_mix *destination,
                  uint32_t mixers, size_t channels, size_t)
{
    auto *source = acquire(static_cast<Output *>(opaque));
    if (!source || obs_source_audio_pending(source)) { obs_source_release(source); return false; }
    *timestamp = obs_source_get_audio_timestamp(source);
    if (!*timestamp) { obs_source_release(source); return false; }
    obs_source_audio_mix input{};
    obs_source_get_audio_mix(source, &input);
    for (size_t mix = 0; mix < MAX_AUDIO_MIXES; ++mix)
        if (mixers & (1u << mix))
            for (size_t channel = 0; channel < channels && channel < MAX_AUDIO_CHANNELS; ++channel)
                if (destination->output[mix].data[channel] && input.output[mix].data[channel])
                    memcpy(destination->output[mix].data[channel], input.output[mix].data[channel], AUDIO_OUTPUT_FRAMES * sizeof(float));
    obs_source_release(source);
    return true;
}
static const char *name(void *) { return "SJ-Controller"; }
static obs_properties_t *properties(void *)
{
    auto *props = obs_properties_create();
    obs_properties_add_text(props, "credits", "<small>SunjooAn · " HYBRID_VERSION "</small>", OBS_TEXT_INFO);
    return props;
}
MODULE_EXPORT bool obs_module_load(void)
{
    obs_source_info info{};
    info.id = "camera_mix_hybrid_output";
    info.type = OBS_SOURCE_TYPE_INPUT;
    info.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW | OBS_SOURCE_COMPOSITE;
    info.get_name = name; info.create = create; info.destroy = destroy; info.update = update;
    info.video_render = render; info.get_width = [](void *data) { return dimension(data, false); };
    info.get_height = [](void *data) { return dimension(data, true); };
    info.enum_active_sources = enumerate; info.enum_all_sources = enumerate;
    info.audio_render = audio; info.get_properties = properties;
    info.video_tick = tick;
    obs_register_source(&info);
    if (qApp) sj::install();
    return true;
}

MODULE_EXPORT void obs_module_unload(void)
{
    if (qApp) sj::uninstall();
}

MODULE_EXPORT void obs_module_post_load(void) { sj::postLoad(); }

#include <QThread>
// UI thread only. Caller releases the returned data. Zero-based indices.
MODULE_EXPORT obs_data_t *sj_controller_multiview_v1(int me,int camera,const char *expected) {
    if(!qApp || QThread::currentThread()!=qApp->thread() || !sj::dock) return nullptr;
    auto &o=*sj::dock;
    if(!o.active||o.legacy||o.engines.size()!=o.banks.size()||o.banks.empty()) return nullptr;
    QJsonArray banks;
    for(int n=0;n<int(o.banks.size());++n){
        auto &b=o.banks[n]; auto &e=o.engines[n];
        if(b.cams.size()!=e.inputs.size()) return nullptr;
        QJsonArray cams;
        for(int i=0;i<int(e.inputs.size());++i){
            auto &slot=e.inputs[i];
            if(!slot.input) return nullptr;
            cams.append(sj::J{{"uuid",QString::fromUtf8(obs_source_get_uuid(slot.input))},{"name",sj::title(slot.input)},{"alias",b.cams[i].alias},{"warning",o.alarms.contains(n*16+i)}});
        }
        banks.append(sj::J{{"label",b.label},{"group",b.groupNo},{"selected",e.selected},{"cameras",cams}});
    }
    sj::J state{{"banks",banks},{"linked",bool(o.linked)}};
    if(camera>=0){
        bool ok=false;
        if(expected && !o.editor && !o.busy() && me>=0 && me<banks.size() && camera<int(o.banks[me].cams.size()) &&
            QJsonDocument(state).toJson(QJsonDocument::Compact)==expected){
            int g=o.banks[me].groupNo;
            ok=o.switchMask(o.linked && g ? o.groupMask(g) : (1<<me),camera);
        }
        state["accepted"]=ok;
    }
    return obs_data_create_from_json(QJsonDocument(state).toJson(QJsonDocument::Compact).constData());
}
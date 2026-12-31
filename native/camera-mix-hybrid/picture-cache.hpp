// SJ-Controller / SunjooAn. SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <util/platform.h>
#include <filesystem>
#include <list>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

// Only private image sources survive a take. Layout belongs to the new PGM scene.
class PictureCache {
    using Source = std::shared_ptr<obs_source_t>;
    struct Entry {
        std::string id, key;
        uint64_t cost;
        Source image;
    };
    // Leave at least the original low-memory limit on small systems. Decide once
    // per output so fluctuations near the threshold cannot cause eviction loops.
    const uint64_t budget = os_get_sys_free_size() >= (4ull << 30) ? 320ull << 20 : 128ull << 20;
    std::list<Entry> entries;
    std::mutex guard;
    using Items = std::vector<obs_sceneitem_t *>;

    static bool collect(obs_scene_t *, obs_sceneitem_t *item, void *ptr)
    {
        auto *s = obs_sceneitem_get_source(item);
        auto &items = *static_cast<Items *>(ptr);
        if (!s || obs_source_removed(s) ||
            (!obs_group_or_scene_from_source(s) && (obs_source_get_output_flags(s) & OBS_SOURCE_AUDIO) &&
             !(obs_source_get_output_flags(s) & OBS_SOURCE_DO_NOT_DUPLICATE))) {
            items.clear();
            items.push_back(nullptr);
            return false;
        }
        items.push_back(item);
        return true;
    }

    Source image(obs_source_t *s, bool prepare, uint64_t &remaining)
    {
        if (strcmp(obs_source_get_unversioned_id(s), "image_source") || obs_source_filter_count(s))
            return {};
        const auto w = obs_source_get_width(s), h = obs_source_get_height(s);
        if (!w || !h || w > 8192 || h > 8192) return {};
        const uint64_t cost = uint64_t(w) * h * 4;
        if (cost > budget) return {};
        auto *settings = obs_source_get_settings(s);
        std::string path = obs_data_get_string(settings, "file");
        bool eligible = !obs_data_get_bool(settings, "unload") && !obs_data_get_bool(settings, "is_slide");
        bool linear = obs_data_get_bool(settings, "linear_alpha");
        obs_data_release(settings);
        if (!eligible || path.size() <= 4 || _stricmp(path.c_str()+path.size()-4, ".png")) return {};
        // A working set larger than the cache must not evict itself on every pass.
        if (cost > remaining) return {};
        remaining -= cost;
        std::error_code ec;
        auto stamp = std::filesystem::last_write_time(std::filesystem::u8path(path), ec);
        if (ec) return {};
        std::string id = obs_source_get_uuid(s);
        std::string key = path + '\0' + obs_source_get_name(s) + '\0' + std::to_string(w) + "/" +
            std::to_string(h) + "/" + std::to_string(obs_source_get_flags(s)) + "/" +
            std::to_string(stamp.time_since_epoch().count()) + (linear ? "L" : "S") +
            (obs_source_enabled(s) ? "1" : "0");
        {
            std::lock_guard<std::mutex> lock(guard);
            for (auto it = entries.begin(); it != entries.end(); ++it)
                if (it->id == id && it->key == key) {
                    entries.splice(entries.begin(), entries, it);
                    return entries.front().image;
                }
        }
        Source copy(obs_source_duplicate(s, obs_source_get_name(s), true), obs_source_release);
        if (!copy || copy.get() == s || obs_source_get_width(copy.get()) != w ||
            obs_source_get_height(copy.get()) != h) return prepare ? Source{} : copy;
        // Never release an OBS object under the cache lock.
        std::list<Entry> retired;
        std::lock_guard<std::mutex> lock(guard);
        uint64_t total = cost;
        for (auto it = entries.begin(); it != entries.end();) {
            auto current = it++;
            if (current->id == id || total + current->cost > budget)
                retired.splice(retired.end(), entries, current);
            else total += current->cost;
        }
        entries.push_front({id, std::move(key), cost, copy});
        return copy;
    }

    static bool replaceItem(obs_scene_t *scene, obs_sceneitem_t *old, obs_source_t *source)
    {
        auto *item = obs_scene_add(scene, source);
        if (!item) return false;
        obs_transform_info tr{};
        obs_sceneitem_crop crop{};
        obs_sceneitem_get_info2(old, &tr);
        obs_sceneitem_get_crop(old, &crop);
        obs_sceneitem_defer_update_begin(item);
        obs_sceneitem_set_crop(item, &crop);
        obs_sceneitem_set_info2(item, &tr);
        obs_sceneitem_set_scale_filter(item, obs_sceneitem_get_scale_filter(old));
        obs_sceneitem_set_blending_method(item, obs_sceneitem_get_blending_method(old));
        obs_sceneitem_set_blending_mode(item, obs_sceneitem_get_blending_mode(old));
        obs_sceneitem_defer_update_end(item);
        obs_sceneitem_force_update_transform(item);
        obs_sceneitem_set_visible(item, obs_sceneitem_visible(old));
        // PRIVATE_REFS has already cloned both transitions into this private
        // snapshot. Transfer their references before removing the old item.
        // Restore initial visibility first so construction never starts a fade.
        for (bool show : {true, false}) {
            auto *effect = obs_sceneitem_get_transition(old, show);
            if (effect && !obs_obj_is_private(effect)) return false;
            obs_sceneitem_set_transition(item, show, effect);
            obs_sceneitem_set_transition_duration(item, show,
                obs_sceneitem_get_transition_duration(old, show));
        }
        obs_sceneitem_select(item, obs_sceneitem_selected(old));
        obs_sceneitem_set_locked(item, obs_sceneitem_locked(old));
        auto *from = obs_sceneitem_get_private_settings(old);
        auto *to = obs_sceneitem_get_private_settings(item);
        obs_data_apply(to, from);
        obs_data_release(to);
        obs_data_release(from);
        const auto id = obs_sceneitem_get_id(old);
        const int pos = obs_sceneitem_get_order_position(old);
        obs_sceneitem_remove(old);
        obs_sceneitem_set_id(item, id);
        obs_sceneitem_set_order_position(item, pos);
        return true;
    }
    struct Pass {
        uint64_t remaining;
        std::unordered_set<obs_source_t *> visited;
        std::unordered_map<obs_source_t *, Source> images;
        size_t nodes = 0;
    };

    // Acquire children under the scene lock, then recurse and load outside it.
    bool prepareTree(obs_source_t *src, Pass &pass, unsigned depth)
    {
        if (depth > 32 || ++pass.nodes > 4096) return false;
        if (!pass.visited.insert(src).second) return true;
        if (auto *scene = obs_group_or_scene_from_source(src)) {
            std::vector<Source> children;
            obs_scene_enum_items(scene, [](obs_scene_t *, obs_sceneitem_t *i, void *data) {
                auto &v = *static_cast<std::vector<Source> *>(data);
                auto *s = obs_sceneitem_get_source(i);
                if (s && (obs_group_or_scene_from_source(s) ||
                          !strcmp(obs_source_get_unversioned_id(s), "image_source")))
                    v.emplace_back(obs_source_get_ref(s), obs_source_release);
                return v.size() <= 4096;
            }, &children);
            for (auto &child : children)
                if (child && !prepareTree(child.get(), pass, depth + 1)) return false;
        } else {
            image(src, true, pass.remaining);
        }
        return true;
    }

    // PRIVATE_REFS already creates private groups, but ordinary nested scenes
    // still point into Preview. Never edit those scenes or any public group.
    bool freeze(obs_scene_t *view, Pass &pass, unsigned depth, bool group)
    {
        if (depth > 32 || ++pass.nodes > 4096 || !obs_obj_is_private(obs_scene_get_source(view)))
            return false;
        Items items;
        obs_scene_enum_items(view, collect, &items);
        if (items.empty()) return true;
        if (!items.front()) return false;
        std::unordered_map<obs_source_t *, Source> copies;
        std::unordered_set<obs_source_t *> groups;
        for (auto *item : items) {
            auto *s = obs_sceneitem_get_source(item);
            if (auto *inner = obs_group_from_source(s)) {
                if (groups.insert(s).second && !freeze(inner, pass, depth + 1, true)) return false;
                continue;
            }
            // OBS marks scenes DO_NOT_DUPLICATE but treats them specially in Studio mode.
            if (!obs_scene_from_source(s) && (obs_source_get_output_flags(s) & OBS_SOURCE_DO_NOT_DUPLICATE)) continue;
            auto &copy = copies[s];
            if (!copy) {
                if (auto *scene = obs_scene_from_source(s)) {
                    auto *child = obs_scene_duplicate(scene, obs_source_get_name(s), OBS_SCENE_DUP_PRIVATE_REFS);
                    if (!child) return false;
                    copy.reset(obs_scene_get_source(child), obs_source_release);
                    if (!freeze(child, pass, depth + 1, false)) return false;
                } else {
                    const bool picture = !strcmp(obs_source_get_unversioned_id(s), "image_source");
                    // OBS normally shares non-image inputs inside groups.
                    if (group && !picture) continue;
                    if (picture) {
                        auto &png = pass.images[s];
                        if (!png) png = image(s, false, pass.remaining);
                        copy = png;
                    }
                    if (!copy) copy.reset(obs_source_duplicate(s, obs_source_get_name(s), true), obs_source_release);
                }
            }
            if (!copy || !replaceItem(view, item, copy.get())) return false;
        }
        return true;
    }
public:
    obs_source_t *snapshot(obs_source_t *src, bool prepare = false)
    {
        auto *scene = obs_scene_from_source(src);
        if (!scene || obs_obj_is_private(src) || obs_source_filter_count(src)) return nullptr;
        Pass pass{budget};
        if (prepare) {
            prepareTree(src, pass, 0);
            return nullptr;
        }
        bool candidate = false;
        obs_scene_enum_items(scene, [](obs_scene_t *, obs_sceneitem_t *i, void *data) {
            auto *s = obs_sceneitem_get_source(i);
            return !(*static_cast<bool *>(data) = s && (obs_group_or_scene_from_source(s) ||
                    !strcmp(obs_source_get_unversioned_id(s), "image_source")));
        }, &candidate);
        if (!candidate) return nullptr;
        auto *view = obs_scene_duplicate(scene, obs_source_get_name(src), OBS_SCENE_DUP_PRIVATE_REFS);
        if (!view) return nullptr;
        Source result(obs_scene_get_source(view), obs_source_release);
        return freeze(view, pass, 0, false) ? obs_source_get_ref(result.get()) : nullptr;
    }
};

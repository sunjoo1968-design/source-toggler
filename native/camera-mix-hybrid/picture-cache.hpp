// SJ-Controller / SunjooAn. SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <list>
#include <memory>
#include <string>


// The cache owns private deep copies, never the editable preview images.
// Each PGM receives a separate scene with its own item transforms and visibility.
class PictureCache {
    using Source = std::shared_ptr<obs_source_t>;
    struct Key {
        std::string bytes;
        uint64_t cost = 0;
        bool valid = true;
        template<class T> void add(const T &v) {
            bytes.append(reinterpret_cast<const char *>(&v), sizeof v);
        }
        void text(const char *s) { bytes.append(s ? s : ""); bytes.push_back(0); }
    };
    struct Entry { std::string id; Key key; Source scene; };
    static constexpr uint64_t budget = 128ull << 20;
    std::list<Entry> entries;
    std::mutex guard;

    static bool inspect(obs_scene_t *, obs_sceneitem_t *item, void *ptr)
    {
        auto &k = *static_cast<Key *>(ptr);
        auto *s = obs_sceneitem_get_source(item);
        if (!s || obs_source_removed(s) || obs_source_filter_count(s) ||
            obs_sceneitem_get_transition(item, true) || obs_sceneitem_get_transition(item, false) ||
            obs_group_or_scene_from_source(s)) return k.valid = false;
        k.text(obs_source_get_uuid(s)); k.text(obs_source_get_name(s));
        if (!strcmp(obs_source_get_unversioned_id(s), "image_source")) {
            auto *settings = obs_source_get_settings(s);
            const char *path = obs_data_get_string(settings, "file");
            const size_t len = strlen(path);
            const auto w = obs_source_get_width(s), h = obs_source_get_height(s);
            k.valid = w && h && w <= 8192 && h <= 8192 && len > 4 &&
                !_stricmp(path + len - 4, ".png") && !obs_data_get_bool(settings, "unload") &&
                !obs_data_get_bool(settings, "is_slide");
            k.text(path); k.add(obs_data_get_bool(settings, "linear_alpha"));
            obs_data_release(settings);
            if (!k.valid) return false;
            k.cost += uint64_t(w) * h * 4;
            if (k.cost > budget) return k.valid = false;
        } else if (!(obs_source_get_output_flags(s) & OBS_SOURCE_DO_NOT_DUPLICATE)) {
            return k.valid = false;
        }
        k.add(obs_source_get_flags(s)); k.add(obs_source_enabled(s));
        k.add(obs_sceneitem_get_id(item)); k.add(obs_sceneitem_visible(item));
        obs_transform_info tr{};
        obs_sceneitem_get_info2(item, &tr);
        k.add(tr.pos); k.add(tr.rot); k.add(tr.scale); k.add(tr.alignment);
        k.add(tr.bounds_type); k.add(tr.bounds_alignment); k.add(tr.bounds); k.add(tr.crop_to_bounds);
        obs_sceneitem_crop crop{};
        obs_sceneitem_get_crop(item, &crop); k.add(crop);
        k.add(obs_sceneitem_get_scale_filter(item)); k.add(obs_sceneitem_get_blending_mode(item));
        k.add(obs_sceneitem_get_blending_method(item));
        return true;
    }
public:
    obs_source_t *snapshot(obs_source_t *src, bool prepare = false)
    {
        auto *scene = obs_scene_from_source(src);
        if (!scene || obs_obj_is_private(src) || obs_source_filter_count(src)) return nullptr;
        Key key;
        key.add(obs_source_get_width(src)); key.add(obs_source_get_height(src));
        obs_scene_enum_items(scene, inspect, &key);
        if (!key.valid || !key.cost) return nullptr;
        const std::string id(obs_source_get_uuid(src));
        Source cached;
        {
            std::lock_guard<std::mutex> lock(guard);
            for (auto it = entries.begin(); it != entries.end(); ++it)
                if (it->id == id && it->key.bytes == key.bytes) {
                    cached = it->scene;
                    entries.splice(entries.begin(), entries, it);
                    break;
                }
        }
        if (!cached) {
            cached.reset(obs_source_duplicate(src, obs_source_get_name(src), true), obs_source_release);
            if (!cached) return nullptr;
            // Release retired OBS objects outside the cache lock.
            std::list<Entry> retired;
            std::lock_guard<std::mutex> lock(guard);
            uint64_t total = key.cost;
            for (auto it = entries.begin(); it != entries.end();) {
                auto current = it++;
                if (current->id == id || total + current->key.cost > budget)
                    retired.splice(retired.end(), entries, current);
                else total += current->key.cost;
            }
            entries.push_front({id, std::move(key), cached});
        }
        if (prepare) return nullptr;
        auto *copy = obs_scene_duplicate(obs_scene_from_source(cached.get()), obs_source_get_name(src),
                                         OBS_SCENE_DUP_PRIVATE_REFS);
        return copy ? obs_scene_get_source(copy) : nullptr;
    }
};

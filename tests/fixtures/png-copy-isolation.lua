-- Isolated OBS only. Append to controller script. Test Scene 1..3 each has Test Camera N; scene 2 adds two static PNG items.
local base_load = script_load
function script_load(settings)
    local restored = obs.obs_data_get_bool(settings,'tested')
    if not restored then
        obs.obs_data_set_int(settings,'duration',200)
        obs.obs_data_set_int(settings,'me_count',2)
        for n=1,2 do
            obs.obs_data_set_int(settings,key(n,'setup_count'),3)
            for i=1,3 do obs.obs_data_set_string(settings,key(n,'pick_'..i),(n==1 and 'Test Scene ' or 'Test Camera ')..i) end
        end
    end
    base_load(settings)
    local function trace(msg) obs.script_log(obs.LOG_INFO,'SJTEST '..msg) end
    local step=0
    local function path(s)
        local d=obs.obs_source_get_settings(s)
        local file=obs.obs_data_get_string(d,'file')
        obs.obs_data_release(d);return file
    end
    local function snapshot()
        local output=obs.obs_get_source_by_name(banks[1].scene)
        local cp=obs.obs_scene_duplicate(obs.obs_scene_from_source(output),'test',obs.OBS_SCENE_DUP_PRIVATE_COPY)
        obs.obs_source_release(output)
        local item=obs.obs_scene_find_source(cp,'ME1 Copy Output')
        assert(item,'wrapper missing')
        local d=obs.obs_source_get_settings(obs.obs_sceneitem_get_source(item))
        local child=obs.obs_get_source_by_uuid(obs.obs_data_get_string(d,'frozen_uuid'))
        obs.obs_data_release(d)
        assert(child,'no frozen child')
        obs.obs_scene_release(cp)
        return child
    end
    local function overlay(s)
        local items=obs.obs_scene_enum_items(obs.obs_scene_from_source(s))
        assert(#items==3,'unexpected overlay count')
        local item=items[3]
        local src=obs.obs_sceneitem_get_source(item)
        local file=path(src)
        local on=obs.obs_sceneitem_visible(item)
        local uuid=obs.obs_source_get_uuid(src)
        obs.sceneitem_list_release(items)
        return file,on,uuid
    end
    local function run()
        obs.timer_remove(run)
        linked_request(2)
        local original=obs.obs_get_source_by_name('Test Scene 2')
        local file,on,uuid=overlay(original)
        local old=snapshot()
        local oldfile,oldon,olduuid=overlay(old)
        assert(on and oldon and oldfile==file and olduuid~=uuid,'not independent')
        local src=obs.obs_get_source_by_name('Test Camera 3')
        local alt=path(src);obs.obs_source_release(src)
        local items=obs.obs_scene_enum_items(obs.obs_scene_from_source(original))
        obs.obs_sceneitem_set_visible(items[3],false)
        local settings=obs.obs_data_create()
        obs.obs_data_set_string(settings,'file',alt)
        obs.obs_source_update(obs.obs_sceneitem_get_source(items[3]),settings)
        obs.obs_data_release(settings)
        obs.sceneitem_list_release(items)
        local next=snapshot()
        local a,b=overlay(next)
        local c,d=overlay(old)
        trace('PGM kept='..tostring(c==file and d)..' new hidden='..tostring(not b)..' file replaced='..tostring(a==alt))
        obs.obs_source_release(next);obs.obs_source_release(old);obs.obs_source_release(original)
        assert(c==file and d and not b and a==alt,'isolation')
        trace('DONE')
    end
    local function ready(e)
        if e==obs.OBS_FRONTEND_EVENT_FINISHED_LOADING then
            assert(setup_all());set_mode('CUT');obs.timer_add(run,500)
        end
    end
    obs.obs_frontend_add_event_callback(ready)
end
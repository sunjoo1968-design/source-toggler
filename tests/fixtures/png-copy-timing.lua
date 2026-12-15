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
    local function run()
        step=step+1
        local k=1+(step-1)%3
        local t=now_ms()
        linked_request(k)
        local elapsed=now_ms()-t
        local output=obs.obs_get_source_by_name(banks[1].scene)
        assert(banks[1].selected==k)
        local scene=obs.obs_scene_from_source(output)
        t=now_ms()
        local ref=obs.obs_scene_duplicate(scene,'testref',obs.OBS_SCENE_DUP_PRIVATE_REFS)
        local refs=now_ms()-t
        obs.obs_scene_release(ref)
        t=now_ms()
        local cp=obs.obs_scene_duplicate(scene,'testcopy',obs.OBS_SCENE_DUP_PRIVATE_COPY)
        local dup=now_ms()-t
        obs.obs_scene_release(cp)
        obs.obs_source_release(output)
        trace(string.format('camera=%d key=%.2f refs=%.2f duplicate=%.2f',k,elapsed,refs,dup))
        if step==15 then obs.timer_remove(run);trace('DONE') end
    end
    local function ready(e)
        if e==obs.OBS_FRONTEND_EVENT_FINISHED_LOADING then
            assert(setup_all());set_mode('CUT')
            local output=obs.obs_get_source_by_name(banks[1].scene)
            obs.obs_frontend_set_current_scene(output);obs.obs_source_release(output)
            obs.timer_add(run,400)
        end
    end
    obs.obs_frontend_add_event_callback(ready)
end
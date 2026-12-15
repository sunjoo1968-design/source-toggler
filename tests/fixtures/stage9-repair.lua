local base_load = script_load
function script_load(settings)
    local restored = obs.obs_data_get_bool(settings,'tested')
    if not restored then
        obs.obs_data_set_int(settings,'duration',200)
        obs.obs_data_set_int(settings,'me_count',8)
        for n=1,8 do
            obs.obs_data_set_int(settings,key(n,'setup_count'),4)
            for i=1,4 do obs.obs_data_set_string(settings,key(n,'pick_'..i),(n==1 and 'Test Scene ' or 'Test Camera ')..i) end
        end
    end
    base_load(settings)
    local function trace(msg) obs.script_log(obs.LOG_INFO,'SJTEST '..msg) end
    local function bind(name,num)
        local settings=obs.obs_data_create_from_json('{"bindings":[{"key":"OBS_KEY_NUM'..num..'"}]}')
        local arr=obs.obs_data_get_array(settings,'bindings')
        obs.obs_hotkey_load(hotkeys[name],arr)
        obs.obs_data_array_release(arr);obs.obs_data_release(settings)
    end
    local function press(i)
        local combo=obs.obs_key_combination()
        combo.modifiers=0
        combo.key=obs.obs_key_from_name('OBS_KEY_NUM'..i)
        obs.obs_hotkey_inject_event(combo,true)
        obs.obs_hotkey_inject_event(combo,false)
    end
    local step=0
    local function run()
        step=step+1
        if step==1 then
            if not restored then
                assert(setup_all(),'setup failed')
                for i=1,4 do bind('camera_'..i,i) end
                for n=2,8 do
                    local m=obs.obs_get_source_by_name(banks[n].manager)
                    local item=obs.obs_scene_get_group(obs.obs_scene_from_source(m),banks[n].cameras[2])
                    obs.obs_source_set_name(obs.obs_sceneitem_get_source(item),'Renamed Group '..n)
                    obs.obs_source_release(m)
                end
                bind('mode_cut',7);bind('mode_mix',8)
                obs.obs_data_set_bool(settings,'tested',true)
            end
            trace('ready '..tostring(restored))
        end
        if step==2 then
            local b=banks[8]
            local wrong=b.selected==1 and 2 or 1
            obs.obs_transition_set(b.engine.fade,obs.obs_scene_get_source(b.engine.views[wrong]))
            select_independent(b,b.selected)
            local active=obs.obs_transition_get_active_source(b.engine.fade)
            local ok=active and obs.obs_source_get_uuid(active)==obs.obs_source_get_uuid(obs.obs_scene_get_source(b.engine.views[b.selected]))
            if active then obs.obs_source_release(active) end
            trace('REPAIR '..tostring(ok))
            assert(ok)
            local save=obs.obs_hotkey_save(hotkeys.camera_2)
            bind('camera_2',1)
            local conflict=key_conflicts()
            trace('CONFLICT '..conflict)
            obs.obs_hotkey_load(hotkeys.camera_2,save)
            obs.obs_data_array_release(save)
            assert(conflict~='' and key_conflicts()=='')
            press(7)
        elseif step==3 then press(1)
        elseif step==4 then
            obs.timer_remove(run)
            trace('DONE selected='..tostring(banks[8].selected))
        end
    end
    local function ready(event)
        if event==obs.OBS_FRONTEND_EVENT_FINISHED_LOADING then run();obs.timer_add(run,500) end
    end
    obs.obs_frontend_add_event_callback(ready)
end
-- Isolated OBS 33 test only. Append to a temporary copy of the script. Never install.
local base_load = script_load
function script_load(settings)
    local restored = obs.obs_data_get_bool(settings,'tested')
    if not restored then
        obs.obs_data_set_int(settings,'duration',200)
        obs.obs_data_set_int(settings,'me_count',2)
        for n=1,2 do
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
                bind('mode_cut',7);bind('mode_mix',8)
                obs.obs_data_set_bool(settings,'tested',true)
            end
            trace('ready '..tostring(restored))
        end
        if step>=2 then
            local a,b=banks[1],banks[2]
            trace(string.format('step %d mode=%s me=%s/%s wait=%s fade=%s/%s',step,a.mode,tostring(a.selected),tostring(b.selected),tostring(linked_pending and linked_pending.index),tostring(switching(a)),tostring(switching(b))))
        end
        local keys={7,2,3,8,4,1,3,7,2,1}
        if keys[step] then press(keys[step]) end
        if step==12 then
            obs.timer_remove(run)
            assert(not linked_pending and banks[1].selected==1 and banks[2].selected==1, 'MIX blocked camera selection')
            trace('DONE')
        end
    end
    local function ready(event)
        if event==obs.OBS_FRONTEND_EVENT_FINISHED_LOADING then run();obs.timer_add(run,450) end
    end
    obs.obs_frontend_add_event_callback(ready)
end

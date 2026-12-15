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
    local step,errors,sent,latest=0,0,0,0
    local function matches(index)
        for n=1,8 do if banks[n].selected~=index or banks[n].restore_pending then return false end end
        for n=1,2 do
            local b=banks[n]
            if b.restore_pending or b.selected~=index then return false end
            local fade=n==1 and b.fade or b.engine.fade
            local live=obs.obs_transition_get_active_source(fade)
            if not live then return false end
            local same
            if n==1 then same=obs.obs_source_get_name(live)==b.cameras[index]
            else same=obs.obs_source_get_uuid(live)==obs.obs_source_get_uuid(obs.obs_scene_get_source(b.engine.views[index])) end
            obs.obs_source_release(live)
            if not same then return false end
        end
        return true
    end
    local function verify(index)
        if not matches(index) then
            errors=errors+1
            if errors<6 then trace('MISMATCH step='..step..' expected='..index..' selected='..tostring(banks[1].selected)..'/'..tostring(banks[2].selected)..' received='..key_count) end
        end
    end
    local function run()
        step=step+1
        if step==1 then
            assert(restored,'missing saved hotkeys')
            local props=script_properties()
            assert(obs.obs_properties_get(props,'key_status'))
            obs.obs_property_button_clicked(obs.obs_properties_get(props,'check_keys'),nil)
            obs.obs_properties_destroy(props)
            press(7)
        elseif step>=2 and step<=1002 then
            if step>2 then verify(latest) end
            if step==1002 then
                trace('CUT checked='..sent..' received='..(key_count-1)..' mismatches='..errors)
                press(8)
            else
                sent=sent+1;latest=(sent%4)+1;press(latest)
            end
        elseif step==1003 then press(2)
        elseif step==1004 then press(3)
        elseif step==1005 then press(4)
        elseif step==1026 then verify(4);press(1)
        elseif step==1027 then press(7)
        elseif step==1028 then press(2)
        elseif step==1030 then verify(2)
        elseif step==1040 then
            obs.timer_remove(run);verify(2)
            trace('DONE received='..key_count..' mismatch='..errors..' queued='..tostring(linked_pending))
        end
    end
    local function ready(event)
        if event==obs.OBS_FRONTEND_EVENT_FINISHED_LOADING then
            local output=obs.obs_get_source_by_name(banks[1].scene)
            assert(output)
            obs.obs_frontend_set_current_scene(output)
            obs.obs_source_release(output)
            obs.timer_add(run,31) end
    end
    obs.obs_frontend_add_event_callback(ready)
end
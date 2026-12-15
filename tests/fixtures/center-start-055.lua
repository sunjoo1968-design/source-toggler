local base_load = script_load
function script_load(settings)
    base_load(settings)
    local step = 0
    local function check(indices)
        for n = 1, 8 do
            local b = banks[n]
            local index = indices[n]
            assert(b.selected == index and not b.restore_pending, 'ME'..n..' actual '..tostring(b.selected)..' expected '..index)
            local live = obs.obs_transition_get_active_source(n == 1 and b.fade or b.engine.fade)
            assert(live, 'missing fade')
            local same
            if n == 1 then same = obs.obs_source_get_name(live) == b.cameras[index]
            else same = obs.obs_source_get_uuid(live) == obs.obs_source_get_uuid(obs.obs_scene_get_source(b.engine.views[index])) end
            obs.obs_source_release(live)
            assert(same, 'PGM mismatch ME'..n)
        end
        obs.script_log(obs.LOG_INFO,'SJ055 PASS '..step..' '..table.concat(indices,','))
    end
    local split = {3,4,1,2,3,4,1,2}
    local function run()
        step = step + 1
        if step == 1 then
            check({2,2,2,2,2,2,2,2})
            for n = 1, 8 do select_independent(banks[n],split[n]) end
        elseif step == 2 then
            check(split)
            assert(setup_all())
        elseif step == 3 then
            check(split)
            obs.obs_data_set_string(settings,'pick_3','Test Scene 1')
            obs.obs_data_set_string(settings,'pick_1','Test Scene 3')
            assert(setup_all())
            split[1] = 1
        elseif step == 4 then
            check(split)
            assert(banks[1].cameras[1]=='Test Scene 3')
            obs.obs_data_set_string(settings,'pick_1','Test Scene 1')
            assert(not setup_all())
            check(split)
            obs.obs_data_set_string(settings,'pick_3','Test Scene 3')
            assert(setup_all())
            split[1] = 3
        elseif step == 5 then
            obs.timer_remove(run)
            check(split)
            obs.script_log(obs.LOG_INFO,'SJ055 DONE')
        end
    end
    obs.timer_add(run,700)
end

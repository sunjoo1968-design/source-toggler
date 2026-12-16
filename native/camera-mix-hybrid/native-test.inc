void runTest() {
    auto &o = *dock;
    auto log = [](QString msg) { blog(LOG_INFO, "[SJTEST] %s", msg.toUtf8().constData()); };
    log("begin " + QString::number(o.engines.size()) + " " + o.status->text());
    auto finish = []() {
        QTimer::singleShot(700, dock, [] { static_cast<QWidget *>(obs_frontend_get_main_window())->close(); });
    };
    if (o.legacy) {
        log("PASS legacy blocked");
        finish();
        return;
    }
    if (o.engines.empty() && o.banks.empty()) {
        Banks draft{Bank(1), Bank(2)};
        for (int i = 1; i <= 4; i++) {
            Cam a, b;
            a.id = uid(named("Test Scene " + QString::number(i)));
            b.id = uid(named("Test Camera " + QString::number(i)));
            draft[0].cams.push_back(a);
            draft[1].cams.push_back(b);
        }
        if (!o.apply(draft)) {
            log("FAIL fresh " + o.error);
            finish();
            return;
        }
        log("PASS fresh");
    }
    if (o.engines.size() < 2) {
        log("FAIL banks");
        finish();
        return;
    }
    auto require = [](bool valid, const char *label) {
        if (!valid)
            throw QString(label);
    };
    try {
        require(o.engines[0].selected == 1 && o.engines[1].selected == 1, "startup");
        if (qEnvironmentVariableIsSet("SJ_DELETE_TEST")) {
            auto old = o.banks;
            auto &slot = o.engines[1].inputs.front();
            OBSSceneItem overlay =
                obs_scene_add(obs_sceneitem_group_get_scene(slot.group), o.engines[1].inputs.back().input);
            obs_source_remove(o.engines[0].out);
            obs_source_remove(o.engines[1].manager);
            obs_scene_prune_sources(sceneOf(o.engines[1].out));
            obs_source_remove(o.engines[1].out);
            require(o.apply(old), "recreate deleted scenes");
            require(old[0].outputId != o.banks[0].outputId && old[1].outputId != o.banks[1].outputId &&
                        old[1].managerId != o.banks[1].managerId,
                    "stale ids");
            require(o.engines[1].selected == 1 && sj::find(sceneOf(o.engines[1].out), o.engines[1].manager),
                    "reconnection");
            require(obs_sceneitem_get_scene(overlay) ==
                        obs_sceneitem_group_get_scene(o.engines[1].inputs.front().group),
                    "overlay");
            obs_sceneitem_remove(overlay);
            require(o.apply(o.banks), "second apply");
            log("PASS deleted ME1 output + ME2 manager/output, overlay, repeated apply");
        }

        auto bs = o.banks;
        OBSDataAutoRelease color = obs_data_create();
        obs_data_set_int(color, "width", 1280);
        obs_data_set_int(color, "height", 720);
        auto fifth = take(obs_source_create("color_source_v3", "SJ-Test-Five", color, nullptr));
        require(fifth != nullptr, "new camera");
        auto trial = bs;
        auto &edit = trial[1].cams[1];
        edit.id = uid(fifth);
        edit.ref.clear();
        require(o.apply(trial) && !o.wanted.empty() && o.engines[1].inputs[1].input.Get() != fifth.Get(),
                "active hold");
        o.mode(false);
        o.selectCam(1, 0);
        o.tick();
        require(o.wanted.empty() && o.engines[1].inputs[1].input.Get() == fifth.Get(), "active replace");
        require(o.apply(bs), "replace restore");
        obs_source_remove(fifth);
        o.selectCam(1, 1);

        auto &slot = o.engines[1].inputs[0];
        auto refs = bs[1].cams[0].refs();
        require(!refs.empty(), "no reference");
        auto item = refs.front().item;
        Transform savedRef(item);
        auto changed = savedRef;
        changed.info.rot = 90;
        changed.info.scale.x = -1;
        changed.crop.left = 8;
        changed.set(item);
        o.refresh = 0;
        o.tick();
        Transform check(slot.primary);
        require(check.info.rot == 90 && check.info.scale.x < 0 && check.crop.left == 8, "sync");
        savedRef.set(item);
        o.refresh = 0;
        o.tick();
        require(o.keys.size() >= 6, "keys");
        auto rollback = bs;
        Bank broken(int(bs.size()) + 1);
        if (bs.size() == 2) {
            broken.cams = bs[1].cams;
            broken.cams[0].group = bs[1].cams[0].group;
            rollback.push_back(broken);
            require(!o.apply(rollback) && !named("ME3 SUB Output"), "rollback");
        }

        require(o.engines[1].inputs[0].primary &&
                    std::abs(obs_sceneitem_get_rot(o.engines[1].inputs[0].primary) + 90) < 0.1,
                "rotation");
        o.mode(false);
        o.selectCam(-1, 2);
        require(o.engines[0].selected == 2 && o.engines[1].selected == 2, "linked");
        auto bad = bs;
        bad[1].cams[0].id = bad[1].cams[1].id;
        require(!o.apply(bad) && o.engines[0].selected == 2, "duplicate");
        std::swap(bs[0].cams[0], bs[0].cams[2]);
        require(o.apply(bs) && o.engines[0].selected == 0, "reorder");
        auto extra = obs_scene_add(obs_sceneitem_group_get_scene(o.engines[1].inputs[0].group),
                                   o.engines[1].inputs[3].input);
        require(extra != nullptr, "overlay");
        OBSSceneItem overlay = extra;
        std::swap(bs[1].cams[0].id, bs[1].cams[1].id);
        std::swap(bs[1].cams[0].ref, bs[1].cams[1].ref);
        require(o.apply(bs) && src(o.engines[1].inputs[0].primary) == lookup(bs[1].cams[0].id).Get() &&
                    obs_sceneitem_get_scene(overlay),
                "replace");
        obs_sceneitem_remove(overlay);
        require(o.apply(o.banks), "repeat");
        auto next = o.banks;
        auto saved = next[1].cams[2];
        next[1].cams.erase(next[1].cams.begin() + 2);
        require(o.apply(next) && !o.wanted.empty() &&
                    uid(o.engines[1].inputs[o.engines[1].selected].input) == saved.id,
                "hold");
        o.selectCam(1, 0);
        o.tick();
        require(o.wanted.empty(), "release");
        require(o.apply(bs), "restore");
        std::swap(bs[0].cams[0], bs[0].cams[2]);
        std::swap(bs[1].cams[0].id, bs[1].cams[1].id);
        std::swap(bs[1].cams[0].ref, bs[1].cams[1].ref);
        require(o.apply(bs), "restore2");
        for (int n = 3; n <= 8; ++n) {
            if (int(bs.size()) >= n)
                continue;
            Bank b(n);
            b.cams = bs[1].cams;
            for (auto &c : b.cams)
                c.group.clear();
            bs.push_back(b);
        }
        require(o.apply(bs), "8 ME");
        auto fewer = o.banks;
        fewer.pop_back();
        require(o.apply(fewer), "disable ME8");
        Bank back(8);
        back.cams = bs[1].cams;
        for (auto &cam : back.cams)
            cam.group.clear();
        fewer.push_back(back);
        require(o.apply(fewer), "re-enable ME8");
        require(!o.keys.empty(), "hotkey registration");
        auto groups = o.banks;
        groups[0].groupNo = 1;
        groups[1].groupNo = 1;
        groups[2].groupNo = 2;
        groups[3].groupNo = 0;
        for (int i = 4; i < 8; ++i)
            groups[i].groupNo = 3;
        require(o.apply(groups), "groups");
        o.mode(false);
        o.selectCam(-1, 0);
        o.selectCam(-2, 1);
        o.selectCam(-3, 2);
        require(o.engines[0].selected == 1 && o.engines[1].selected == 1 && o.engines[2].selected == 2 &&
                    o.engines[3].selected == 0,
                "group isolation");
        require(o.backups.size() == 5, "five backups");
        auto alt = o.banks;
        alt[1].groupNo = 4;
        require(o.apply(alt) && o.restoreBackup(0) && o.banks[1].groupNo == 1, "restore history");
        o.safety = 2;
        auto camera = o.engines[1].inputs[3].input;
        obs_source_set_enabled(camera, false);
        bool blocked =
            !o.switchMask(o.groupMask(1), 3) && o.engines[0].selected == 1 && o.engines[1].selected == 1;
        o.refresh = 0;
        o.tick();
        bool warned = o.alarms.contains(19);
        obs_source_set_enabled(camera, true);
        o.safety = 1;
        require(blocked && warned, "signal");
        auto managerID = o.banks[1].managerId;
        obs_source_remove(o.engines[1].manager);
        obs_scene_prune_sources(sceneOf(o.engines[1].out));
        o.refresh = 0;
        o.repairAfter = 1;
        o.tick();
        require(!o.broken(1) && managerID != o.banks[1].managerId, "auto repair");
        require(o.groupMask(1) == 3 && o.groupMask(2) == 4, "group mask after repair");
        o.engines[0].busy = os_gettime_ns() + 500000000ULL;
        o.selectCam(-2, 2);
        o.selectCam(-3, 3);
        require(o.engines[2].selected == 3 && o.waiting.size() == 1, "parallel group queues");
        o.engines[0].busy = 0;
        o.tick();
        require(o.engines[0].selected == 2 && o.engines[1].selected == 2 && o.waiting.empty(), "queued group");
        o.setDeck(true);
        o.remote = true;
        o.handleRemote();
        require(vendor != nullptr && o.deckEnabled, "control api");
        o.mini->setChecked(true);
        log("PASS groups + backups + signal + auto repair + external registration");
        o.mode(true);
        o.selectCam(-1, 1);
        o.selectCam(-1, 3);
        QTimer::singleShot(850, dock, [finish, log] {
            auto &o = *dock;
            bool ok = o.engines.size() == 8;
            for (auto &e : o.engines) {
                OBSSourceAutoRelease t = obs_transition_get_active_source(e.fade);
                if (e.selected != 3 || t.Get() != e.inputs[3].target())
                    ok = false;
            }
            log(ok ? "PASS 8ME MIX queue and active sources" : "FAIL mix");
            o.mode(false);
            o.selectCam(0, 1);
            o.selectCam(1, 0);
            o.selectCam(2, 2);
            o.mode(true);
            auto parent = o.parentWidget();
            if (auto pane = qobject_cast<QDockWidget *>(parent)) {
                pane->setFloating(true);
                pane->resize(640, 735);
                pane->show();
            }
            o.grab().save(qEnvironmentVariable("SJ_NATIVE_QA") + "/dock.png");
            QTimer::singleShot(120, dock, [] {
                dock->grab().save(qEnvironmentVariable("SJ_NATIVE_QA") + "/dock.png");
                if (dock->editor) {
                    auto tab = dock->editor->findChild<QTabBar *>();
                    if (tab)
                        tab->setCurrentIndex(1);
                    for (auto btn : dock->editor->findChildren<QPushButton *>())
                        if (btn->text() == "ME1에서 가져오기")
                            btn->click();
                }
            });
            QTimer::singleShot(400, dock, [] {
                if (dock->editor) {
                    dock->editor->grab().save(qEnvironmentVariable("SJ_NATIVE_QA") + "/settings.png");
                    for (auto btn : dock->editor->findChildren<QPushButton *>())
                        if (btn->text() == "적용") {
                            btn->click();
                            blog(LOG_INFO, "[SJTEST] UI apply %s", dock->status->text().toUtf8().constData());
                            break;
                        }
                    dock->editor->reject();
                }
            });
            o.settings();
            QTimer::singleShot(200, dock, [] {
                if (!dock->editor)
                    return;
                auto table = dock->editor->findChild<QTableWidget *>();
                if (!table) {
                    dock->editor->reject();
                    return;
                }
                auto first = static_cast<Capture *>(table->cellWidget(0, 0));
                auto second = static_cast<Capture *>(table->cellWidget(1, 0));
                auto bind = [](Capture *c, int vk) {
                    c->click();
                    QKeyEvent e(QEvent::KeyPress, Qt::Key_F11, Qt::ControlModifier, 0, vk, 0);
                    QApplication::sendEvent(c, &e);
                };
                bind(first, 0x7a);
                bind(second, 0x7a);
                for (auto btn : dock->editor->findChildren<QPushButton *>())
                    if (btn->text() == "일괄 적용") {
                        bool blocked = !btn->isEnabled();
                        bind(second, 0x7b);
                        bool valid = blocked && btn->isEnabled();
                        dock->editor->grab().save(qEnvironmentVariable("SJ_NATIVE_QA") + "/keys.png");
                        blog(LOG_INFO, "[SJTEST] %s conflict check", valid ? "PASS" : "FAIL");
                        if (valid)
                            btn->click();
                        else
                            dock->editor->reject();
                        return;
                    }
                dock->editor->reject();
            });
            o.shortcuts();
            o.saveKeys();
            log(o.bindings["camera_1"].toArray().size() ? "PASS key persisted" : "FAIL keys");
            QTimer::singleShot(160, dock, [] {
                if (dock->editor) {
                    dock->editor->grab().save(qEnvironmentVariable("SJ_NATIVE_QA") + "/tools.png");
                    dock->editor->reject();
                }
            });
            o.preferences();
            obs_frontend_save();
            finish();
        });
    } catch (QString msg) {
        log("FAIL " + msg + " " + o.error);
        finish();
    }
}

// SPDX-License-Identifier: GPL-2.0-or-later
// SJ-Controller · SunjooAn
#pragma once
#include <obs.hpp>
#include "obs-websocket-api.h"
#include <util/platform.h>
#include <obs-frontend-api.h>
#include <QtWidgets>
#include <QLocalServer>
#include <QLocalSocket>
#include <vector>
#include <functional>
#include <cmath>
namespace sj {
using J = QJsonObject;
using A = QJsonArray;
using S = obs_source_t *;
using I = obs_sceneitem_t *;
using V = obs_scene_t *;
using std::vector;
constexpr auto typeId = "camera_mix_hybrid_output";
constexpr auto storeKey = "sj_controller_native_v1";
QString uid(S s) { return s ? QString::fromUtf8(obs_source_get_uuid(s)) : QString(); }
QString title(S s) { return s ? QString::fromUtf8(obs_source_get_name(s)) : QString(); }
S src(I i) { return i ? obs_sceneitem_get_source(i) : nullptr; }
OBSSource take(S s) {
    // Undo and our runtime can keep a deleted OBS source alive by UUID.
    OBSSource result = s && !obs_source_removed(s) ? s : nullptr;
    obs_source_release(s);
    return result;
}
OBSSource lookup(QString id) { return id.isEmpty() ? OBSSource{} : take(obs_get_source_by_uuid(id.toUtf8())); }
OBSSource named(QString n) { return n.isEmpty() ? OBSSource{} : take(obs_get_source_by_name(n.toUtf8())); }
QString str(J j, QString k, QString def = {}) {
    auto s = j[k].toString();
    return s.isEmpty() ? def : s;
}
J json(obs_data_t *d) { return d ? QJsonDocument::fromJson(obs_data_get_json(d)).object() : J{}; }
bool flag(S s, const char *k) {
    if (!s)
        return false;
    OBSDataAutoRelease d = obs_source_get_settings(s);
    return obs_data_get_bool(d, k);
}
vector<OBSSceneItem> items(V v) {
    vector<OBSSceneItem> a;
    if (v)
        obs_scene_enum_items(
            v,
            [](V, I i, void *p) {
                static_cast<vector<OBSSceneItem> *>(p)->emplace_back(i);
                return true;
            },
            &a);
    return a;
}
I find(V v, S s) {
    for (auto &i : items(v))
        if (src(i) == s)
            return i;
    return nullptr;
}
V sceneOf(S s) {
    return s ? (obs_source_is_group(s) ? obs_group_from_source(s) : obs_scene_from_source(s)) : nullptr;
}
bool forbidden(S s, QSet<QString> &seen) {
    if (!s || obs_source_removed(s))
        return true;
    if (seen.contains(uid(s)))
        return false;
    seen.insert(uid(s));
    if (!strcmp(obs_source_get_unversioned_id(s), typeId) || flag(s, "camera_mix_hybrid_manager") ||
        flag(s, "camera_mix_hybrid_group"))
        return true;
    for (auto &i : items(sceneOf(s)))
        if (forbidden(src(i), seen))
            return true;
    return false;
}
bool allowed(S s, bool first) {
    if (!s || obs_obj_is_private(s) || obs_source_is_group(s) ||
        !(obs_source_get_output_flags(s) & OBS_SOURCE_VIDEO))
        return false;
    if (first && !obs_source_is_scene(s))
        return false;
    QSet<QString> seen;
    return !forbidden(s, seen);
}
struct Transform {
    obs_transform_info info{};
    obs_sceneitem_crop crop{};
    explicit Transform(I i) {
        obs_sceneitem_get_info2(i, &info);
        obs_sceneitem_get_crop(i, &crop);
    }
    void set(I i) {
        obs_sceneitem_defer_update_begin(i);
        obs_sceneitem_set_info2(i, &info);
        obs_sceneitem_set_crop(i, &crop);
        obs_sceneitem_defer_update_end(i);
    }
};
void mirror(I a, I b) {
    Transform x(a), y(b);
    if (memcmp(&x.info, &y.info, sizeof x.info) || memcmp(&x.crop, &y.crop, sizeof x.crop))
        x.set(b);
    if (obs_sceneitem_get_scale_filter(a) != obs_sceneitem_get_scale_filter(b))
        obs_sceneitem_set_scale_filter(b, obs_sceneitem_get_scale_filter(a));
    if (obs_sceneitem_get_blending_mode(a) != obs_sceneitem_get_blending_mode(b))
        obs_sceneitem_set_blending_mode(b, obs_sceneitem_get_blending_mode(a));
    if (obs_sceneitem_get_blending_method(a) != obs_sceneitem_get_blending_method(b))
        obs_sceneitem_set_blending_method(b, obs_sceneitem_get_blending_method(a));
}
struct Ref {
    OBSSceneItem item;
    float angle = 0;
    float sx = 1, sy = 1, widthScale = 1, heightScale = 1;
};
void scan(V v, QString id, vector<Ref> &a, Ref path = {}, int depth = 0) {
    if (!v || depth > 16 || a.size() > 32)
        return;
    for (auto &i : items(v)) {
        Ref r = path;
        r.item = i;
        Transform t(i);
        r.angle += t.info.rot * (r.sx * r.sy);
        r.widthScale *= std::abs(t.info.scale.x);
        r.heightScale *= std::abs(t.info.scale.y);
        r.sx *= t.info.scale.x < 0 ? -1 : 1;
        r.sy *= t.info.scale.y < 0 ? -1 : 1;
        if (uid(src(i)) == id)
            a.push_back(r);
        else if (obs_sceneitem_is_group(i))
            scan(obs_sceneitem_group_get_scene(i), id, a, r, depth + 1);
    }
}
struct Cam {
    QString id, ref, group, alias;
    int occurrence = 0;
    bool raw = false;
    J save() const {
        return {{"id", id}, {"ref", ref}, {"group", group}, {"alias", alias}, {"occ", occurrence}, {"raw", raw}};
    }
    vector<Ref> refs() const {
        vector<Ref> a;
        auto s = lookup(ref);
        scan(sceneOf(s), id, a);
        return a;
    }
};
struct Bank {
    QString label, out, manager, wrap, outputId, managerId, wrapperId, baseId;
    int start = 1, groupNo = 1;
    bool sync = true, keep = true, inheritSize = false;
    vector<Cam> cams;
    Bank(int n = 1)
        : label("ME" + QString::number(n)), out(label + (n == 1 ? " PGM Output" : " SUB Output")),
          manager(label + " Camera Inputs"), wrap(label + " Copy Output") {}
    J save() const {
        A a;
        for (auto &c : cams)
            a.append(c.save());
        return {{"label", label},
                {"out", out},
                {"manager", manager},
                {"wrap", wrap},
                {"outputId", outputId},
                {"managerId", managerId},
                {"wrapperId", wrapperId},
                {"baseId", baseId},
                {"start", start},
                {"groupNo", groupNo},
                {"sync", sync}, {"inheritSize", inheritSize},
                {"keep", keep},
                {"cams", a}};
    }
    static Bank read(J j) {
        Bank b;
        b.label = str(j, "label");
        b.out = str(j, "out");
        b.manager = str(j, "manager");
        b.wrap = str(j, "wrap");
        b.outputId = str(j, "outputId");
        b.managerId = str(j, "managerId");
        b.wrapperId = str(j, "wrapperId");
        b.baseId = str(j, "baseId");
        b.start = j["start"].toInt(1);
        b.groupNo = qBound(0, j["groupNo"].toInt(1), 4);
        b.sync = j["sync"].toBool(true);
        b.inheritSize = j["inheritSize"].toBool(false);
        b.keep = j["keep"].toBool(true);
        for (auto v : j["cams"].toArray()) {
            auto x = v.toObject();
            b.cams.push_back({str(x, "id"), str(x, "ref"), str(x, "group"), str(x, "alias"), x["occ"].toInt(),
                              x["raw"].toBool()});
        }
        return b;
    }
};
using Banks = vector<Bank>;
A encode(const Banks &bs) {
    A a;
    for (auto &b : bs)
        a.append(b.save());
    return a;
}
Banks decode(A a) {
    Banks bs;
    for (auto j : a)
        bs.push_back(Bank::read(j.toObject()));
    return bs;
}
void infer(Banks &bs) {
    if (bs.empty())
        return;
    for (size_t n = 1; n < bs.size(); ++n)
        for (auto &c : bs[n].cams)
            if (!c.raw && c.ref.isEmpty()) {
                for (auto &base : bs[0].cams) {
                    c.ref = base.id;
                    if (!c.refs().empty())
                        break;
                    c.ref.clear();
                }
            }
}
Banks migrate(J d) {
    Banks bs;
    for (int n = 1; n <= qBound(1, d["me_count"].toInt(1), 8); ++n) {
        Bank b(n);
        QString num = QString::number(n), p = n == 1 ? "" : "me" + num + "_";
        b.label = str(d, "me_label_" + num, b.label);
        b.out =
            str(d, p + "scene", str(d, "output_name_" + num, b.label + (n == 1 ? " PGM Output" : " SUB Output")));
        b.manager = str(d, p + "manager", str(d, "input_name_" + num, b.label + " Camera Inputs"));
        b.wrap = b.label + " Copy Output";
        b.outputId = uid(named(b.out));
        b.managerId = uid(named(b.manager));
        b.wrapperId = uid(named(b.wrap));
        if (n == 1)
            b.baseId = uid(named(str(d, "output", b.label + " PGM Camera MIX")));
        int k = 0;
        for (auto v : d[p + "cameras"].toArray()) {
            QString name = str(v.toObject(), "value"), ix = QString::number(++k);
            Cam c;
            if (n > 1) {
                auto g = lookup(str(d, p + "sj_group_uuid_" + ix));
                if (!g)
                    g = named(name);
                c.group = uid(g);
                if (g) {
                    OBSDataAutoRelease meta = obs_source_get_settings(g);
                    name = obs_data_get_string(meta, "camera_mix_origin");
                }
            } else
                c.id = str(d, "sj_input_uuid_" + ix);
            if (!lookup(c.id))
                c.id = uid(named(name));
            if (c.id.isEmpty())
                c.id = uid(named(str(d, p + "pick_" + ix)));
            b.cams.push_back(c);
        }
        if (b.cams.empty())
            break;
        bs.push_back(b);
    }
    infer(bs);
    return bs;
}
struct Slot {
    OBSSource input;
    OBSSceneItem group, primary, copy;
    OBSScene view;
    S target() const { return view ? obs_scene_get_source(view) : input.Get(); }
};
struct Engine {
    OBSSource fade, wrapper, base, out, manager;
    OBSSceneItem baseItem, liveItem;
    vector<Slot> inputs;
    int selected = 1;
    quint64 busy = 0;
    void publish(int ms) {
        for (S s : {wrapper.Get(), base.Get()})
            if (s && !strcmp(obs_source_get_unversioned_id(s), typeId)) {
                OBSDataAutoRelease configData = obs_source_get_settings(s);
                obs_data_set_string(configData, "live_uuid", obs_source_get_uuid(fade));
                obs_data_set_string(configData, "snapshot_uuid", obs_source_get_uuid(inputs[selected].target()));
                obs_data_set_string(configData, "sj_cache_owner", obs_source_get_uuid(wrapper));
                obs_data_set_int(configData, "mix_duration_ms", ms);
                obs_source_update(s, configData);
            }
    }
    void select(int index, int ms, bool mix) {
        S target = inputs[index].target();
        if (mix && selected != index && obs_transition_start(fade, OBS_TRANSITION_MODE_AUTO, ms, target))
            busy = os_gettime_ns() + uint64_t(ms + 50) * 1000000;
        else {
            obs_transition_set(fade, target);
            busy = 0;
        }
        selected = index;
        for (int i = 0; i < int(inputs.size()); ++i)
            if (inputs[i].group)
                obs_sceneitem_set_visible(inputs[i].group, i == index);
        publish(ms);
    }
};

struct Changes {
    vector<std::function<void()>> undo, finish;
    ~Changes() {
        for (auto it = undo.rbegin(); it != undo.rend(); ++it)
            (*it)();
    }
    void commit() {
        for (auto &f : finish)
            f();
        undo.clear();
    }
    OBSSource scene(QString &id, QString name, bool manager) {
        auto s = lookup(id);
        if (!s) {
            if (named(name))
                throw name + " 이름 사용 중";
            OBSCanvasAutoRelease canvas = obs_get_main_canvas();
            OBSSceneAutoRelease sc = obs_canvas_scene_create(canvas, name.toUtf8());
            if (!sc)
                throw name + " 생성 실패";
            s = obs_scene_get_source(sc);
            undo.push_back([s] { obs_source_remove(s); });
            if (manager) {
                OBSDataAutoRelease d = obs_source_get_settings(s);
                obs_data_set_bool(d, "camera_mix_hybrid_manager", true);
            }
        }
        if (!obs_source_is_scene(s) || (manager && !flag(s, "camera_mix_hybrid_manager")))
            throw name + " 장면 확인 필요";
        id = uid(s);
        if (title(s) != name)
            finish.push_back([s, name] { obs_source_set_name(s, name.toUtf8()); });
        return s;
    }
    OBSSource output(QString &id, QString name, int bank) {
        auto s = lookup(id);
        if (!s) {
            if (named(name))
                throw name + " 이름 사용 중";
            OBSDataAutoRelease d = obs_data_create();
            obs_data_set_int(d, "camera_mix_hybrid_bank", bank);
            obs_data_set_bool(d, "camera_mix_hybrid_output", !bank);
            s = take(obs_source_create(typeId, name.toUtf8(), d, nullptr));
            if (!s)
                throw name + " 출력 생성 실패";
            undo.push_back([s] { obs_source_remove(s); });
        }
        OBSDataAutoRelease d = obs_source_get_settings(s);
        if (strcmp(obs_source_get_unversioned_id(s), typeId) ||
            obs_data_get_int(d, "camera_mix_hybrid_bank") != bank)
            throw name + " 출력 충돌";
        id = uid(s);
        return s;
    }
    OBSSceneItem add(V v, S s) {
        if (auto i = find(v, s))
            return OBSSceneItem(i);
        OBSSceneItem item = obs_scene_add(v, s);
        if (!item)
            throw title(s) + " 연결 실패";
        obs_sceneitem_set_visible(item, false);
        undo.push_back([item] { obs_sceneitem_remove(item); });
        return item;
    }
};
void syncCam(const Cam &c, Slot &slot, bool inheritSize=false) {
    if (!slot.primary || c.ref.isEmpty() || !obs_sceneitem_get_scene(slot.primary))
        return;
    auto refs = c.refs();
    if (c.occurrence < 0 || c.occurrence >= int(refs.size()))
        return;
    auto &r = refs[c.occurrence];
    Transform from(r.item), to(slot.primary);
    auto old = to;
    to.info.rot = r.angle;
    to.info.scale.x = std::abs(to.info.scale.x) * r.sx;
    to.info.scale.y = std::abs(to.info.scale.y) * r.sy;
    if(inheritSize) {
        to.info.scale.x = r.widthScale * r.sx;
        to.info.scale.y = r.heightScale * r.sy;
        to.info.bounds_type = from.info.bounds_type;
        to.info.bounds = from.info.bounds;
        to.info.bounds_alignment = from.info.bounds_alignment;
        to.info.crop_to_bounds = from.info.crop_to_bounds;
    }
    to.crop = from.crop;
    if (memcmp(&old.info, &to.info, sizeof to.info) || memcmp(&old.crop, &to.crop, sizeof to.crop))
        to.set(slot.primary);
}
void buildSlot(Changes &tx, Engine &e, Bank &b, Cam &c, Slot &slot, int k) {
    V manager = sceneOf(e.manager);
    auto g = lookup(c.group);
    if (g && (!flag(g, "camera_mix_hybrid_group") || !find(manager, g)))
        throw b.label + " 그룹 확인 필요";
    if (!g) {
        QString name = b.label + "-" + title(slot.input);
        if (named(name))
            name += " " + QUuid::createUuid().toString(QUuid::Id128).left(6);
        slot.group = obs_scene_add_group2(manager, name.toUtf8(), true);
        if (!slot.group)
            throw name + " 그룹 생성 실패";
        tx.undo.push_back([i = slot.group] { obs_sceneitem_remove(i); });
        obs_sceneitem_set_visible(slot.group, false);
        g = src(slot.group);
        c.group = uid(g);
    } else
        slot.group = find(manager, g);
    V inner = obs_sceneitem_group_get_scene(slot.group);
    OBSSceneItem old;
    for (auto &i : items(inner)) {
        OBSDataAutoRelease d = obs_sceneitem_get_private_settings(i);
        if (obs_data_get_bool(d, "camera_mix_hybrid_primary")) {
            old = i;
            break;
        }
    }
    if (!old) {
        OBSDataAutoRelease d = obs_source_get_settings(g);
        old = find(inner, named(obs_data_get_string(d, "camera_mix_origin")));
    }
    if (old && src(old) == slot.input.Get())
        slot.primary = old;
    else {
        OBSSceneItem i = obs_scene_add(inner, slot.input);
        if (!i)
            throw b.label + " 입력 교체 실패";
        tx.undo.push_back([i] { obs_sceneitem_remove(i); });
        obs_sceneitem_set_visible(i, false);
        if (old && b.keep) {
            mirror(old, i);
            obs_sceneitem_set_locked(i, obs_sceneitem_locked(old));
        }
        OBSDataAutoRelease meta = obs_sceneitem_get_private_settings(i);
        obs_data_set_bool(meta, "camera_mix_hybrid_primary", true);
        tx.finish.push_back([i, old] {
            if (old) {
                auto pos = obs_sceneitem_get_order_position(old);
                obs_sceneitem_remove(old);
                obs_sceneitem_set_order_position(i, pos);
            }
            obs_sceneitem_set_visible(i, true);
        });
        slot.primary = i;
    }
    tx.finish.push_back([g, input = slot.input, k] {
        OBSDataAutoRelease d = obs_source_get_settings(g);
        obs_data_set_bool(d, "camera_mix_group", true);
        obs_data_set_bool(d, "camera_mix_hybrid_group", true);
        obs_data_set_string(d, "camera_mix_origin", obs_source_get_name(input));
        obs_data_set_int(d, "sj_controller_slot", k + 1);
    });
    OBSSceneAutoRelease view =
        obs_scene_create_private((b.label + " MIX view " + QString::number(k + 1)).toUtf8());
    if (!view)
        throw b.label + " 화면 생성 실패";
    slot.view = view;
    slot.copy = obs_scene_add(view, g);
    if (!slot.copy)
        throw b.label + " 화면 연결 실패";
    mirror(slot.group, slot.copy);
}
struct Controller;
struct Key {
    Controller *owner;
    QString name;
    int bank, index;
    obs_hotkey_id id;
};
struct RemoteBus {
    QMutex mutex;
    QList<J> queue;
    QByteArray state;
    bool enabled = false;
    int serial = 0;
    void reset() {
        QMutexLocker guard(&mutex);
        queue.clear();
        enabled = false;
        state.clear();
    }
};
static RemoteBus bus;
static obs_websocket_vendor vendor = nullptr;
void request(obs_data_t *in, obs_data_t *out, void *) {
    auto cmd = json(in);
    auto action = str(cmd, "action");
    QMutexLocker guard(&bus.mutex);
    obs_data_set_bool(out, "enabled", bus.enabled);
    if (!bus.enabled)
        return;
    if (action == "status") {
        OBSDataAutoRelease state = obs_data_create_from_json(bus.state.constData());
        if (state)
            obs_data_set_obj(out, "state", state);
        return;
    }
    if (action == "select") {
        int cam = cmd["camera"].toInt(), me = cmd["me"].toInt(-1);
        QString group = str(cmd, "group");
        bool valid =
            (me >= 1 && me <= 8 && !cmd.contains("group")) ||
            (!cmd.contains("me") && (group == "all" || (group.size() == 1 && QString("ABCD").contains(group))));
        if (!valid || cam < 1 || cam > 16) {
            obs_data_set_string(out, "error", "invalid target");
            return;
        }
    } else if (action != "cut" && action != "mix") {
        obs_data_set_string(out, "error", "unsupported action");
        return;
    }
    if (bus.queue.size() >= 32) {
        obs_data_set_string(out, "error", "busy");
        return;
    }
    if (bus.serial == INT_MAX)
        bus.serial = 0;
    cmd["sequence"] = ++bus.serial;
    bus.queue.append(cmd);
    obs_data_set_int(out, "queued", bus.serial);
}
void postLoad() {
    vendor = obs_websocket_register_vendor("sj-controller");
    if (vendor && !obs_websocket_vendor_register_request(vendor, "Control", request, nullptr))
        vendor = nullptr;
}

struct Controller : QWidget {
    int lastSeq = 0;
    bool lastOk = false;
    Banks banks, wanted;
    vector<Engine> engines;
    // Coalesce fast key bursts. Resolve the current bank only after the selection
    // has been published. No queued task retains a scene across collection changes.
    QTimer prepareTimer;
    void schedulePictures() {
        if (!prepareTimer.isSingleShot()) {
            prepareTimer.setSingleShot(true);
            connect(&prepareTimer, &QTimer::timeout, this, [this] {
                if (engines.empty()) return;
                auto &e = engines.front();
                if (!e.wrapper || e.selected < 0 || e.selected >= int(e.inputs.size())) return;
                auto *input = e.inputs[e.selected].input.Get();
                if (!input || obs_source_removed(input)) return;
                calldata_t cd{};
                calldata_set_string(&cd, "uuid", obs_source_get_uuid(input));
                proc_handler_call(obs_source_get_proc_handler(e.wrapper), "sj_prepare_png", &cd);
                calldata_free(&cd);
            });
        }
        prepareTimer.start(15);
    }
    QTimer timer;
    QLabel *status = nullptr;
    QTabBar *tabs = nullptr;
    QVBoxLayout *grid = nullptr;
    QPushButton *cut = nullptr, *mix = nullptr, *link = nullptr, *lock = nullptr, *gear = nullptr;
    QSpinBox *duration = nullptr;
    QPointer<QDialog> editor;
    vector<std::unique_ptr<Key>> keys;
    J bindings, retired;
    QString error;
    bool legacy = false, locked = false, linked = false, mixing = true, independent = true, active = false;
    int ms = 200;
    quint64 refresh = 0;
    Controller();
    int columns = 4;
    void resizeEvent(QResizeEvent *ev) override {
        QWidget::resizeEvent(ev);
        int count = width() < 340 ? 2 : width() < 435 ? 3 : 4;
        if (count != columns || (compact && ev->size().width() != ev->oldSize().width())) {
            columns = count;
            paintBanks();
        }
    }
    void paintBanks();
    void settings();
    void registerKeys();
    void clearKeys();
    void saveKeys();
    void reset() {
        active = false;
        setDeck(false);
        bus.reset();
        backups = {};
        alarms.clear();
        badSince.clear();
        remote = false;
        repairAfter = 0;
        repairTries = 0;
        lastSeq = 0;
        lastOk = false;
        timer.stop();
        if (editor)
            editor->reject();
        clearKeys();
        engines.clear();
        banks.clear();
        wanted.clear();
        bindings = {};
        retired = {};
        legacy = false;
        waiting.clear();
        error.clear();
    }
    void report(QString msg) {
        status->setStyleSheet(msg.startsWith("●") ? "color:#52dfa0" : "color:#ffc364");
        status->setText(msg);
        status->setToolTip(msg);
    }
    void mode(bool m) {
        mixing = m;
        cut->setChecked(!m);
        mix->setChecked(m);
    }
    bool busy() {
        for (auto &e : engines)
            if (e.busy > os_gettime_ns())
                return true;
        return false;
    }
    bool apply(Banks draft, bool boot = false, bool backup = true) {
        error.clear();
        J before;
        if (backup && !boot && !banks.empty() && wanted.empty())
            before = snapshot();
        try {
            if (legacy)
                throw QString("기존 Lua 등록 해제 후 OBS를 다시 시작하세요");
            if (!boot && (busy() || !waiting.empty()))
                throw QString("전환 완료 후 적용하세요");
            if (draft.empty() || draft.size() > 8)
                throw QString("ME 1~8개 필요");
            infer(draft);
            Banks desired = draft;
            vector<Engine> next(draft.size());
            Changes tx;
            bool held = false;
            QSet<QString> names, roles;
            QSet<QString> labels;
            for (int n = 0; n < int(draft.size()); ++n) {
                auto &b = draft[n];
                if (n && b.outputId.isEmpty() && retired.contains(QString::number(n))) {
                    auto prior = Bank::read(retired[QString::number(n)].toObject());
                    if (prior.out == b.out || prior.wrap == b.wrap || prior.manager == b.manager) {
                        b.outputId = prior.outputId;
                        b.wrapperId = prior.wrapperId;
                        b.baseId = prior.baseId;
                        b.managerId = prior.managerId;
                        b.wrap = prior.wrap;
                        for (size_t k = 0; k < qMin(prior.cams.size(), b.cams.size()); ++k)
                            if (b.cams[k].group.isEmpty())
                                b.cams[k].group = prior.cams[k].group;
                    }
                }
                if (b.out.trimmed().isEmpty())
                    b.out = b.label + (n ? " SUB Output" : " PGM Output");
                if (b.manager.trimmed().isEmpty())
                    b.manager = b.label + " Camera Inputs";
                if (labels.contains(b.label))
                    throw b.label + " ME 이름 중복";
                labels.insert(b.label);
                auto &e = next[n];
                int count = int(b.cams.size());
                if (count < 2 || count > 16 || b.start < 0 || b.start >= count)
                    throw b.label + " 카메라 수 또는 시작 번호 확인";
                if (b.label.trimmed().isEmpty())
                    throw QString("ME 이름을 입력하세요");
                for (auto pair :
                     {qMakePair(b.out, b.outputId),
                      qMakePair(n ? b.manager : b.label + " PGM Camera MIX", n ? b.managerId : b.baseId),
                      qMakePair(b.wrap, b.wrapperId)}) {
                    auto s = named(pair.first);
                    if (pair.first.isEmpty() || names.contains(pair.first) || (s && uid(s) != pair.second) ||
                        (!pair.second.isEmpty() && roles.contains(pair.second)))
                        throw pair.first + " 이름 또는 역할 중복";
                    names.insert(pair.first);
                    if (!pair.second.isEmpty())
                        roles.insert(pair.second);
                }
                QSet<QString> seen, groups;
                for (auto &c : b.cams) {
                    auto s = lookup(c.id);
                    if (!allowed(s, n == 0) || seen.contains(c.id))
                        throw b.label + " 입력 누락·중복 또는 순환 연결";
                    if (roles.contains(c.id))
                        throw b.label + " 출력 재입력 불가";
                    seen.insert(c.id);
                    if (!c.group.isEmpty() && groups.contains(c.group))
                        throw b.label + " 그룹 중복";
                    groups.insert(c.group);
                    if (n && b.sync && !c.ref.isEmpty() &&
                        (c.occurrence < 0 || c.occurrence >= int(c.refs().size())))
                        throw b.label + " " + title(s) + " 기준 장면 확인";
                }
                e.selected = b.start;
                if (!boot && n < int(engines.size())) {
                    auto &prev = engines[n];
                    int at = prev.selected;
                    Cam live = banks[n].cams[at];
                    int same = -1, group = -1;
                    for (int k = 0; k < count; k++) {
                        if (b.cams[k].id == live.id)
                            same = k;
                        if (n && b.cams[k].group == live.group)
                            group = k;
                    }
                    if (same >= 0 && (!n || same == group))
                        e.selected = same;
                    else if (lookup(live.id) && !obs_source_removed(prev.inputs[at].input)) {
                        if (same >= 0) {
                            if (group >= 0)
                                std::swap(b.cams[same].group, b.cams[group].group);
                            b.cams[same].group = live.group;
                            e.selected = same;
                        } else {
                            e.selected = group >= 0 ? group : qMin(at, count - 1);
                            b.cams[e.selected] = live;
                            held = true;
                        }
                    }
                }
            }
            for (auto &b : draft)
                for (auto &c : b.cams)
                    if (roles.contains(c.id) || names.contains(title(lookup(c.id))))
                        throw b.label + " 출력 순환 연결";
            for (int n = 0; n < int(draft.size()); ++n) {
                auto &b = draft[n];
                auto &e = next[n];
                e.out = tx.scene(b.outputId, b.out, false);
                e.wrapper = tx.output(b.wrapperId, b.wrap, n + 1);
                if (n) {
                    const auto oldManager = b.managerId;
                    e.manager = tx.scene(b.managerId, b.manager, true);
                    // Only recover controller groups from this bank after its manager was deleted.
                    if (!oldManager.isEmpty() && oldManager != b.managerId) {
                        for (const auto &cam : b.cams) {
                            auto group = lookup(cam.group);
                            if (!group || !flag(group, "camera_mix_hybrid_group"))
                                continue;
                            auto item = tx.add(sceneOf(e.manager), group);
                            if (n < int(engines.size()) && uid(engines[n].manager) == oldManager) {
                                for (auto &old : engines[n].inputs)
                                    if (src(old.group) == group.Get()) {
                                        mirror(old.group, item);
                                        obs_sceneitem_set_locked(item, obs_sceneitem_locked(old.group));
                                        break;
                                    }
                            }
                        }
                    }
                    e.base = e.manager;
                } else
                    e.base = tx.output(b.baseId, b.label + " PGM Camera MIX", 0);
                V out = sceneOf(e.out);
                e.baseItem = tx.add(out, e.base);
                bool existed = sj::find(out, e.wrapper) != nullptr;
                e.liveItem = tx.add(out, e.wrapper);
                if (!existed) {
                    if (n < int(engines.size()) && obs_source_removed(engines[n].out))
                        mirror(engines[n].liveItem, e.baseItem);
                    mirror(e.baseItem, e.liveItem);
                    obs_sceneitem_set_order_position(e.liveItem, obs_sceneitem_get_order_position(e.baseItem));
                }
                e.fade = take(obs_source_create_private("fade_transition", (b.label + " MIX").toUtf8(), nullptr));
                if (!e.fade)
                    throw QString("OBS Fade 전환을 찾지 못했습니다");
                obs_video_info video{};
                obs_get_video_info(&video);
                obs_transition_set_size(e.fade, video.base_width, video.base_height);
                obs_transition_set_alignment(e.fade, OBS_ALIGN_CENTER);
                obs_transition_set_scale_type(e.fade, OBS_TRANSITION_SCALE_ASPECT);
                for (int k = 0; k < int(b.cams.size()); ++k) {
                    auto &c = b.cams[k];
                    auto &slot = e.inputs.emplace_back();
                    slot.input = lookup(c.id);
                    if (!slot.input)
                        throw b.label + " 입력 소실";
                    if (n)
                        buildSlot(tx, e, b, c, slot, k);
                }
            }
            tx.commit();
            if (!before.isEmpty())
                remember(before);
            for (int n = 0; n < int(next.size()); ++n) {
                auto &e = next[n];
                auto &b = draft[n];
                if (n) {
                    for (auto &i : items(sceneOf(e.manager)))
                        if (obs_sceneitem_is_group(i) && flag(src(i), "camera_mix_hybrid_group") &&
                            i.Get() != e.inputs[e.selected].group.Get())
                            obs_sceneitem_set_visible(i, false);
                    if (b.sync)
                        for (int k = 0; k < int(b.cams.size()); ++k)
                            syncCam(b.cams[k], e.inputs[k], b.inheritSize);
                } else {
                    OBSDataAutoRelease configData = obs_source_get_settings(e.base);
                    OBSDataArrayAutoRelease a = obs_data_array_create();
                    for (auto &slot : e.inputs) {
                        OBSDataAutoRelease entry = obs_data_create();
                        obs_data_set_string(entry, "value", obs_source_get_name(slot.input));
                        obs_data_array_push_back(a, entry);
                    }
                    obs_data_set_array(configData, "sources", a);
                    auto proc = obs_source_get_proc_handler(e.wrapper);
                    for (auto &slot : e.inputs) {
                        calldata_t cd{};
                        calldata_set_string(&cd, "uuid", obs_source_get_uuid(slot.input));
                        proc_handler_call(proc, "sj_prepare_png", &cd);
                        calldata_free(&cd);
                    }
                }
                e.select(e.selected, ms, false);
                obs_sceneitem_set_visible(e.liveItem, true);
                obs_sceneitem_set_visible(e.baseItem, false);
                if (held) {
                    auto cams = desired[n].cams;
                    desired[n] = b;
                    for (size_t i = 0; i < cams.size(); ++i)
                        if (cams[i].id != b.cams[i].id) {
                            auto group = b.cams[i].group;
                            if (cams[i].group.isEmpty())
                                cams[i].group = group;
                            desired[n].cams[i] = cams[i];
                        }
                }
            }
            for (int n = int(draft.size()); n < int(banks.size()); ++n)
                retired[QString::number(n)] = banks[n].save();
            for (int n = 0; n < int(draft.size()); ++n)
                retired.remove(QString::number(n));
            banks = draft;
            engines = std::move(next);
            wanted = held ? desired : Banks{};
            waiting.clear();
            alarms.clear();
            badSince.clear();
            registerKeys();
            paintBanks();
            report(held ? "송출 입력 교체 대기 · 다른 카메라 선택 시 적용" : "● 정상");
            return true;
        } catch (const QString &why) {
            error = why;
            report(why);
            blog(LOG_WARNING, "[SJ-Controller] %s", why.toUtf8().constData());
            return false;
        }
    }

    // A group request is one atomic operation even when a previous MIX is running.
    struct Request {
        int mask, index;
    };
    QList<Request> waiting;
    A backups;
    int safety = 1, compactCols = 4, compactHeight = 34, compactFont = 12;
    bool compact = false, showNames = false, autoRepair = true;
    QPushButton *mini = nullptr, *tools = nullptr;
    QMap<int, QString> alarms;
    QHash<QString, quint64> badSince;
    quint64 repairAfter = 0;
    int repairTries = 0;
    bool remote = false;
    void preferences();
    void shortcuts();
    J snapshot() {
        saveKeys();
        return {{"banks", encode(wanted.empty() ? banks : wanted)},
                {"retired", retired},
                {"hotkeys", bindings},
                {"mix", mixing},
                {"linked", linked},
                {"ms", ms},
                {"independent", independent},
                {"safety", safety},
                {"compact", compact},
                {"cols", compactCols},
                {"height", compactHeight},
                {"font", compactFont},
                {"names", showNames},
                {"autoRepair", autoRepair}};
    }
    void options(const J &d) {
        safety = qBound(0, d["safety"].toInt(1), 2);
        compactCols = qBound(2, d["cols"].toInt(4), 8);
        compactHeight = qBound(28, d["height"].toInt(34), 72);
        compactFont = qBound(10, d["font"].toInt(12), 22);
        showNames = d["names"].toBool();
        autoRepair = d["autoRepair"].toBool(true);
        mini->setChecked(d["compact"].toBool());
    }
    void remember(J d) {
        if (d["banks"].toArray().isEmpty())
            return;
        if (!backups.isEmpty()) {
            auto last = backups.first().toObject();
            last.remove("time");
            if (last == d)
                return;
        }
        d["time"] = QDateTime::currentDateTime().toString("yyyy-MM-dd HH:mm:ss");
        backups.prepend(d);
        while (backups.size() > 5)
            backups.removeLast();
    }
    bool restoreBackup(int index) {
        if (index < 0 || index >= backups.size() || !wanted.empty() || locked || legacy)
            return false;
        auto d = backups[index].toObject();
        auto target = decode(d["banks"].toArray());
        auto previous = snapshot();
        for (int i = 0; i < int(qMin(target.size(), banks.size())); ++i) {
            auto &b = target[i];
            auto &live = banks[i];
            b.outputId = live.outputId;
            b.managerId = live.managerId;
            b.wrapperId = live.wrapperId;
            b.baseId = live.baseId;
            b.wrap = live.wrap;
        }
        if (!apply(target, false, false))
            return false;
        clearKeys();
        bindings = d["hotkeys"].toObject();
        independent = d["independent"].toBool(true);
        registerKeys();
        options(d);
        mode(d["mix"].toBool());
        link->setChecked(d["linked"].toBool());
        duration->setValue(d["ms"].toInt(200));
        remember(previous);
        paintBanks();
        obs_frontend_save();
        return true;
    }
    int groupMask(int group) const {
        int mask = 0;
        for (int i = 0; i < int(engines.size()); ++i)
            if (banks[i].groupNo == group)
                mask |= 1 << i;
        return mask;
    }
    QString health(S s, int depth = 0) {
        if (!s || obs_source_removed(s))
            return "소스 없음";
        if (!obs_source_enabled(s))
            return "사용 안 함";
        if (auto v = sceneOf(s)) {
            if (depth > 8)
                return {};
            bool visible = false;
            QString problem;
            for (auto &i : items(v))
                if (obs_sceneitem_visible(i)) {
                    visible = true;
                    auto issue = health(src(i), depth + 1);
                    if (!issue.isEmpty()) {
                        problem = issue;
                        break;
                    }
                }
            return visible ? problem : QString("표시 항목 없음");
        }
        auto flags = obs_source_get_output_flags(s);
        if (!(flags & OBS_SOURCE_VIDEO))
            return {};
        if (flags & OBS_SOURCE_CONTROLLABLE_MEDIA) {
            auto state = obs_source_media_get_state(s);
            if (state == OBS_MEDIA_STATE_ERROR)
                return "미디어 오류";
            if (state == OBS_MEDIA_STATE_ENDED && obs_source_showing(s))
                return "재생 종료";
        }
        if (obs_source_get_width(s) && obs_source_get_height(s)) {
            badSince.remove(uid(s));
            return {};
        }
        if (!obs_source_showing(s)) {
            badSince.remove(uid(s));
            return {};
        }
        auto now = os_gettime_ns();
        auto &since = badSince[uid(s)];
        if (!since)
            since = now;
        return now - since > 2000000000ULL ? QString("영상 크기 없음") : QString();
    }
    bool broken(int i) const {
        auto &e = engines[i];
        if (obs_source_removed(e.out) || obs_source_removed(e.base) || obs_source_removed(e.wrapper) ||
            !obs_sceneitem_get_scene(e.baseItem) || !obs_sceneitem_get_scene(e.liveItem))
            return true;
        if (i)
            for (auto &s : e.inputs)
                if (!obs_sceneitem_get_scene(s.group) || !obs_sceneitem_get_scene(s.primary))
                    return true;
        return false;
    }
    bool repair() {
        if (legacy || locked || banks.empty() || busy() || !wanted.empty() || !waiting.empty())
            return false;
        auto bs = banks;
        for (int i = 1; i < int(engines.size()); ++i)
            for (int k = 0; k < int(engines[i].inputs.size()); ++k)
                if (!obs_sceneitem_get_scene(engines[i].inputs[k].group) &&
                    !obs_source_removed(engines[i].manager))
                    bs[i].cams[k].group.clear();
        auto ok = apply(bs);
        if (ok) {
            repairAfter = 0;
            repairTries = 0;
            report("● 연결 복구 완료");
            obs_frontend_save();
        }
        return ok;
    }
    bool switchMask(int mask, int k) {
        if (!active || legacy || !mask || mask >> engines.size() || k < 0 || k >= 16)
            return false;
        bool wait = false;
        for (int i = 0; i < int(engines.size()); ++i)
            if (mask & (1 << i)) {
                auto &e = engines[i];
                if (k >= int(e.inputs.size()) || obs_source_removed(e.inputs[k].input) || broken(i)) {
                    report("입력 또는 연결 없음 · 전환 취소");
                    return false;
                }
                if (safety == 2 && !health(e.inputs[k].input).isEmpty()) {
                    report(banks[i].label + " 신호 경고 · 전환 차단");
                    return false;
                }
                wait |= e.busy > os_gettime_ns();
            }
        // Keep unaffected MEs queued when a newer request only supersedes part of a group.
        for(auto &r:waiting) r.mask &= ~mask;
        waiting.removeIf([](auto r) { return !r.mask; });
        if (wait) {
            waiting.append({mask, k});
            return true;
        }
        const auto transitionMs=ms;
        const bool useMix=mixing;
        for (int i = 0; i < int(engines.size()); ++i)
            if (mask & (1 << i))
                engines[i].select(k, transitionMs, useMix);
        if (mask & 1) schedulePictures();
        paintBanks();
        return true;
    }
    void selectCam(int n, int k) {
        if (n >= int(engines.size()))
            return;
        switchMask(n == -1 ? ((1 << engines.size()) - 1) : n < 0 ? groupMask(-1 - n) : (1 << n), k);
    }
    QLocalServer *deck = nullptr;
    bool deckEnabled = false;
    bool execute(const J &cmd) {
        if (!active || legacy || engines.empty() || editor)
            return false;
        auto action = str(cmd, "action");
        if (action == "select") {
            int k = cmd["camera"].toInt(), n = cmd["me"].toInt();
            QString g = str(cmd, "group");
            int mask = 0;
            if (k < 1 || k > 16)
                return false;
            if (g.isEmpty() && n >= 1 && n <= 8)
                mask = 1 << (n - 1);
            else if (g == "all")
                mask = (1 << engines.size()) - 1;
            else if (g.size() == 1 && QString("ABCD").contains(g))
                mask = groupMask(int(QString("ABCD").indexOf(g)) + 1);
            return switchMask(mask, k - 1);
        }
        if (action == "cut" || action == "mix") {
            mode(action == "mix");
            return true;
        }
        return false;
    }
    J state() const {
        A result;
        for (int n = 0; n < int(engines.size()); ++n) {
            auto &e = engines[n];
            auto &b = banks[n];
            A alerts;
            for (int i = 0; i < int(e.inputs.size()); ++i)
                if (alarms.contains(n * 16 + i))
                    alerts.append(J{{"camera", i + 1}, {"reason", alarms[n * 16 + i]}});
            result.append(J{{"me", n + 1},
                            {"group", b.groupNo ? QString("ABCD").mid(b.groupNo - 1, 1) : "independent"},
                            {"camera", e.selected + 1},
                            {"alerts", alerts}});
        }
        return {{"version", HYBRID_VERSION},
                {"mode", mixing ? "MIX" : "CUT"},
                {"banks", result},
                {"lastSequence", lastSeq},
                {"accepted", lastOk}};
    }
    void setDeck(bool on) {
        deckEnabled = on;
        if (!on) {
            if (deck)
                deck->close();
            return;
        }
        if (!deck) {
            deck = new QLocalServer(this);
            deck->setSocketOptions(QLocalServer::UserAccessOption);
            connect(deck, &QLocalServer::newConnection, this, [this] {
                while (deck->hasPendingConnections()) {
                    auto socket = deck->nextPendingConnection();
                    if (!socket)
                        break;
                    socket->setReadBufferSize(2049);
                    connect(socket, &QLocalSocket::disconnected, socket, &QObject::deleteLater);
                    QTimer::singleShot(1500, socket, [socket] { socket->abort(); });
                    auto consume = [this, socket] {
                        if (!deckEnabled || socket->bytesAvailable() > 2048) {
                            socket->abort();
                            return;
                        }
                        if (!socket->canReadLine() || socket->property("used").toBool())
                            return;
                        socket->setProperty("used", true);
                        auto req = QJsonDocument::fromJson(socket->readLine()).object();
                        bool ok = str(req, "action") == "status" || execute(req);
                        auto dataOut = state();
                        dataOut["ok"] = ok;
                        socket->write(QJsonDocument(dataOut).toJson(QJsonDocument::Compact) + "\n");
                        socket->disconnectFromServer();
                    };
                    connect(socket, &QLocalSocket::readyRead, socket, consume);
                    consume();
                }
            });
        }
        if (!deck->isListening() && !deck->listen("SunjooAn.SJController.v1")) {
            deckEnabled = false;
            report("Stream Deck 연결 실패 · 다른 OBS 확인");
        }
    }

    void handleRemote();
    void tick() {
        if (!active || legacy)
            return;
        handleRemote();
        for (int j = waiting.size() - 1; j >= 0; --j) {
            auto req = waiting[j];
            bool wait = false;
            for (int i = 0; i < int(engines.size()); ++i)
                if ((req.mask & (1 << i)) && engines[i].busy > os_gettime_ns())
                    wait = true;
            if (!wait) {
                waiting.removeAt(j);
                switchMask(req.mask, req.index);
            }
        }
        if (!wanted.empty() && !busy()) {
            bool ready = false;
            for (int n = 0; n < int(engines.size()); ++n)
                for (int k = 0; k < int(banks[n].cams.size()); ++k)
                    if (wanted[n].cams[k].id != banks[n].cams[k].id && engines[n].selected != k)
                        ready = true;
            if (ready && !apply(wanted, false, false))
                wanted.clear();
        }
        bool slow = os_gettime_ns() > refresh;
        if (slow) {
            refresh = os_gettime_ns() + 350000000;
            bool changed = false, damaged = false;
            QMap<int, QString> current;
            for (int n = 0; n < int(engines.size()); ++n) {
                auto &e = engines[n];
                auto &b = banks[n];
                if (broken(n))
                    damaged = true;
                if (!obs_source_removed(e.out) && title(e.out) != b.out) {
                    b.out = title(e.out);
                    changed = true;
                }
                if (n && !obs_source_removed(e.manager) && title(e.manager) != b.manager) {
                    b.manager = title(e.manager);
                    changed = true;
                }
                for (int k = 0; k < int(e.inputs.size()); ++k) {
                    auto &slot = e.inputs[k];
                    QString issue = health(slot.input);
                    if (!issue.isEmpty() && (safety || obs_source_removed(slot.input)))
                        current[n * 16 + k] = issue;
                }
            }
            if (current != alarms) {
                alarms = current;
                changed = true;
                if (alarms.empty() && wanted.empty())
                    report("● 정상");
            }
            if (damaged) {
                auto now = os_gettime_ns();
                if (!repairAfter)
                    repairAfter = now + 2500000000ULL;
                if (autoRepair && !locked && !editor && !busy() && wanted.empty() && waiting.empty() &&
                    now >= repairAfter && repairTries < 2) {
                    ++repairTries;
                    repairAfter = now + 5000000000ULL;
                    if (repair())
                        return;
                } else if (!repairTries)
                    report("연결 누락 · 도구에서 복구");
            } else {
                repairAfter = 0;
                repairTries = 0;
                if (!alarms.empty()) {
                    int k = alarms.firstKey();
                    report(banks[k / 16].label + " CAM " + QString::number(k % 16 + 1) + " · " + alarms.first());
                }
            }
            if (changed)
                paintBanks();
        }
        for (size_t n = 1; n < engines.size(); ++n) {
            auto &e = engines[n];
            mirror(e.liveItem, e.baseItem);
            for (size_t k = 0; k < e.inputs.size(); ++k) {
                auto &s = e.inputs[k];
                mirror(s.group, s.copy);
                if (slow && banks[n].sync)
                    syncCam(banks[n].cams[k], s, banks[n].inheritSize);
            }
        }
    }
};

QString initials(QString s) {
    QString result;
    QString codes = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
    for (auto ch : s) {
        int v = ch.unicode() - 0xac00;
        result += v >= 0 && v < 11172 ? codes[v / 588] : ch;
    }
    return result;
}
struct Picker : QComboBox {
    QFrame *panel;
    QListWidget *list;
    QLineEdit *query;
    Picker() {
        panel = new QFrame(this, Qt::Popup);
        auto layout = new QVBoxLayout(panel);
        query = new QLineEdit;
        query->setPlaceholderText("이름 · 초성 검색");
        list = new QListWidget;
        layout->addWidget(query);
        layout->addWidget(list);
        connect(query, &QLineEdit::textChanged, this, [this](QString s) {
            for (int k = 0; k < list->count(); ++k) {
                auto i = list->item(k);
                i->setHidden(!i->text().contains(s, Qt::CaseInsensitive) &&
                             !initials(i->text()).contains(s, Qt::CaseInsensitive));
            }
        });
        connect(list, &QListWidget::itemClicked, this, [this](QListWidgetItem *i) {
            panel->hide();
            setCurrentIndex(list->row(i));
        });
        connect(query, &QLineEdit::returnPressed, this, [this] {
            for (int i = 0; i < list->count(); ++i)
                if (!list->item(i)->isHidden()) {
                    panel->hide();
                    setCurrentIndex(i);
                    break;
                }
        });
    }
    void showPopup() override {
        list->clear();
        query->clear();
        for (int i = 0; i < count(); ++i)
            list->addItem(itemText(i));
        list->setCurrentRow(currentIndex());
        auto pt = mapToGlobal(QPoint(0, height()));
        auto area = screen()->availableGeometry();
        int h = qMin(310, 90 + count() * 28);
        int w = qMax(width(), 235);
        panel->setGeometry(qMin(pt.x(), area.right() - w),
                           pt.y() + h > area.bottom() ? pt.y() - height() - h : pt.y(), w, h);
        panel->show();
        query->setFocus();
    }
};
const char *style = R"(
QWidget#sjMain,QDialog#sjConfig{background:#1d2027;color:#eee;}
QPushButton,QComboBox,QLineEdit,QSpinBox{padding:5px;border:1px solid #505867;border-radius:4px;background:#323744;color:white;}
QPushButton:hover{background:#475165;} QPushButton:checked,QPushButton#ok{background:#116ac1;}
QPushButton:disabled{color:#818996;}QPushButton#live{background:#a51c35;border:1px solid #f04a60;font-weight:bold;}
QTabBar::tab{padding:8px 14px;background:#1d2027;}QTabBar::tab:selected{border-bottom:2px solid #27c9ee;color:#64def3;}
QTableWidget{gridline-color:#404550;}QHeaderView::section{padding:5px;background:#303643;}
)";
QString credit() { return "SunjooAn · v" HYBRID_VERSION; }
QPushButton *button(QBoxLayout *l, QString t, bool toggle = false) {
    auto b = new QPushButton(t);
    b->setCheckable(toggle);
    b->setAutoDefault(false);
    l->addWidget(b);
    return b;
}
QHBoxLayout *line(QVBoxLayout *l) {
    auto h = new QHBoxLayout;
    l->addLayout(h);
    return h;
}
Controller::Controller() {
    setObjectName("sjMain");
    setStyleSheet(sj::style);
    auto l = new QVBoxLayout(this);
    l->setContentsMargins(6, 6, 6, 6);
    auto top = line(l);
    tabs = new QTabBar;
    tabs->setExpanding(false);
    top->addWidget(tabs, 1);
    lock = button(top, "방송 잠금", true);
    gear = button(top, "⚙ 설정");
    mini = button(top, "소형", true);
    tools = button(top, "도구");
    connect(mini, &QPushButton::toggled, this, [this](bool v) {
        compact = v;
        paintBanks();
    });
    connect(tools, &QPushButton::clicked, this, &Controller::preferences);
    auto scroll = new QScrollArea;
    scroll->setWidgetResizable(true);
    auto pad = new QWidget;
    grid = new QVBoxLayout(pad);
    grid->setSizeConstraint(QLayout::SetMinAndMaxSize);
    grid->setContentsMargins(3, 3, 3, 3);
    scroll->setWidget(pad);
    l->addWidget(scroll, 1);
    auto h = line(l);
    cut = button(h, "CUT", true);
    mix = button(h, "MIX", true);
    duration = new QSpinBox;
    duration->setRange(50, 5000);
    duration->setSuffix(" ms");
    duration->setValue(ms);
    h->addWidget(duration);
    link = button(h, "ME 연동", true);
    auto foot = line(l);
    status = new QLabel;
    status->setWordWrap(true);
    foot->addWidget(status, 1);
    foot->addWidget(new QLabel(credit()));
    connect(cut, &QPushButton::clicked, this, [this] { mode(false); });
    connect(mix, &QPushButton::clicked, this, [this] { mode(true); });
    connect(duration, &QSpinBox::valueChanged, this, [this](int v) { ms = v; });
    connect(link, &QPushButton::toggled, this, [this](bool v) { linked = v; });
    connect(lock, &QPushButton::toggled, this, [this](bool v) {
        locked = v;
        gear->setDisabled(v || legacy);
        tools->setDisabled(v || legacy);
    });
    connect(gear, &QPushButton::clicked, this, &Controller::settings);
    connect(tabs, &QTabBar::currentChanged, this, [this] { paintBanks(); });
    connect(&timer, &QTimer::timeout, this, &Controller::tick);
    mode(true);
    paintBanks();
    report("설정에서 카메라를 추가하세요");
}
void Controller::paintBanks() {
    QSignalBlocker guard(tabs);
    int chosen = qBound(0, tabs->currentIndex(), int(banks.size()));
    while (tabs->count())
        tabs->removeTab(0);
    tabs->addTab("전체");
    for (auto &b : banks)
        tabs->addTab(b.label);
    tabs->setCurrentIndex(chosen);
    while (auto item = grid->takeAt(0)) {
        if (auto w = item->widget()) {
            w->hide();
            w->deleteLater();
        }
        delete item;
    }
    QStringList colors = {"#154651", "#223c62", "#443259"};
    for (int n = 0; n < int(engines.size()); ++n) {
        if (chosen && chosen != n + 1)
            continue;
        auto &b = banks[n];
        auto &e = engines[n];
        const QString groupName = b.groupNo ? QString("ABCD").mid(b.groupNo - 1, 1) : "독립";
        auto head = new QLabel(b.label + "  [" + groupName + "]" + "      ·      CAM " +
                               QString::number(e.selected + 1) + "   " + title(e.inputs[e.selected].input));
        head->setTextFormat(Qt::PlainText);
        head->setStyleSheet("font-weight:bold;padding:6px;background:" + colors[n % 3]);
        if (!compact)
            grid->addWidget(head);
        auto body = new QWidget;
        auto g = new QGridLayout(body);
        g->setVerticalSpacing(6);
        g->setAlignment(Qt::AlignTop);
        int cols = compact ? qMax(1, qMin(compactCols, (width() - 105) / 55)) : columns;
        int heightKey = compact ? qMax(compactHeight, compactFont * (showNames ? 2 : 1) + 14) : 54;
        body->setFixedHeight(((int(b.cams.size()) + cols - 1) / cols) * (heightKey + (compact ? 6 : 13)));
        if (compact) {
            head->setText(b.label + " " + groupName);
            head->setToolTip(b.label);
            head->setFixedWidth(76);
            g->addWidget(head, 0, 0, (int(b.cams.size()) + cols - 1) / cols, 1);
        }
        g->setContentsMargins(0, 0, 0, 0);
        grid->addWidget(body);
        for (int i = 0; i < int(b.cams.size()); ++i) {
            auto &c = b.cams[i];
            auto label = c.alias.isEmpty() ? title(e.inputs[i].input) : c.alias;
            auto key = new QPushButton((i == e.selected ? "● " : "") + QString("CAM %1\n").arg(i + 1) +
                                       fontMetrics().elidedText(label, Qt::ElideRight, 84));
            if (compact) {
                key->setText((i == e.selected ? "● " : "") + QString::number(i + 1) +
                             (showNames ? "\n" + fontMetrics().elidedText(label, Qt::ElideRight, 54) : ""));
                key->setStyleSheet(QString("font-size:%1px;padding:1px;").arg(compactFont));
            }
            key->setFixedHeight(heightKey);
            key->setSizePolicy(QSizePolicy::Ignored, QSizePolicy::Preferred);
            key->setMinimumWidth(58);
            key->setToolTip(title(e.inputs[i].input));
            if (i == e.selected)
                key->setObjectName("live");
            if (!wanted.empty() && wanted[n].cams[i].id != c.id)
                key->setStyleSheet("border:2px solid orange;");
            if (alarms.contains(n * 16 + i)) {
                key->setToolTip(label + " · " + alarms[n * 16 + i]);
                key->setText("⚠ " + key->text());
                key->setStyleSheet(key->styleSheet() + "border:2px solid #ffb349;color:#ffca77;");
            }
            g->addWidget(key, i / cols, i % cols + int(compact));
            connect(key, &QPushButton::clicked, this, [this, n, i] {
                if (n < int(engines.size()))
                    selectCam(linked && banks[n].groupNo ? -1 - banks[n].groupNo : n, i);
            });
        }
    }
    grid->addStretch();
}
struct Rows : QTableWidget {
    std::function<void(int, int)> moveRow;
    Rows() : QTableWidget(0, 6) {
        setDragEnabled(true);
        setAcceptDrops(true);
        setDragDropMode(InternalMove);
        setSelectionBehavior(SelectRows);
        setSelectionMode(SingleSelection);
        verticalHeader()->hide();
        setHorizontalHeaderLabels({"번호", "카메라 소스", "기준 장면", "회전", "이름", "상태"});
        horizontalHeader()->setSectionResizeMode(QHeaderView::Stretch);
        for (int k : {0, 3, 5}) {
            horizontalHeader()->setSectionResizeMode(k, QHeaderView::Fixed);
            setColumnWidth(k, k == 3 ? 70 : 48);
        }
    }
    void dropEvent(QDropEvent *e) override {
        if (e->source() == this) {
            int dest = rowAt(int(e->position().y()));
            if (dest < 0 && e->position().y() >= 0) dest=rowCount()-1;
            if (dest >= 0 && currentRow() >= 0 && dest!=currentRow())
                moveRow(currentRow(), dest);
            e->acceptProposedAction();
        }
    }
};
void children(V v, QStringList &ids, int depth = 0) {
    if (depth > 16)
        return;
    for (auto &i : items(v)) {
        auto s = src(i);
        if (obs_sceneitem_is_group(i))
            children(obs_sceneitem_group_get_scene(i), ids, depth + 1);
        else if (allowed(s, false) && !ids.contains(uid(s)))
            ids << uid(s);
    }
}
void Controller::settings() {
    if (editor || legacy || locked)
        return;
    QDialog dlg(this);
    editor = &dlg;
    dlg.setWindowTitle("SJ-Controller 설정");
    dlg.setObjectName("sjConfig");
    dlg.setStyleSheet(sj::style);
    dlg.resize(840, 640);
    Banks draft = wanted.empty() ? banks : wanted;
    if (draft.empty()) {
        draft.emplace_back(1);
        draft.front().cams.resize(4);
    }
    int n = qMax(0, tabs->currentIndex() - 1);
    n = qMin(n, int(draft.size()) - 1);
    auto l = new QVBoxLayout(&dlg);
    auto bar = line(l);
    auto tab = new QTabBar;
    bar->addWidget(tab, 1);
    auto plus = button(bar, "＋"), dup = button(bar, "복제"), minus = button(bar, "ME 삭제");
    auto nameRow = line(l);
    auto name = new QLineEdit;
    auto output = new QLineEdit;
    auto manager = new QLineEdit;
    nameRow->addWidget(new QLabel("이름"));
    nameRow->addWidget(name);
    auto fill = button(nameRow, "ME1에서 가져오기");
    auto h = line(l);
    h->addWidget(new QLabel("출력 장면"));
    h->addWidget(output);
    auto cap = new QLabel("입력 장면");
    h->addWidget(cap);
    h->addWidget(manager);
    auto table = new Rows;
    l->addWidget(table, 1);
    auto row = line(l);
    auto add = button(row, "＋ 추가"), del = button(row, "− 삭제"), up = button(row, "↑"), down = button(row, "↓");
    row->addStretch();
    auto sync = new QCheckBox("원본 회전 동기화"), keep = new QCheckBox("기존 배치 유지"),
         keysBox = new QCheckBox("ME별 단축키");
    keysBox->setChecked(independent);
    auto options = line(l);
    auto sizeSync=new QCheckBox("원본 크기");
    sizeSync->setToolTip("회전·반전·자르기와 함께 기준 장면의 크기를 동기화합니다.");
    options->addWidget(sync);
    options->addWidget(sizeSync);
    options->addWidget(keep);
    options->addWidget(keysBox);
    auto opts = line(l);
    opts->addWidget(new QLabel("시작 카메라"));
    auto start = new QComboBox;
    opts->addWidget(start);
    opts->addWidget(new QLabel("연동 그룹"));
    auto groupBox = new QComboBox;
    groupBox->addItems({"독립", "A", "B", "C", "D"});
    opts->addWidget(groupBox);
    opts->addStretch();
    auto message = new QLabel;
    message->setStyleSheet("color:#ffb359");
    message->setWordWrap(true);
    l->addWidget(message);
    auto bottom = line(l);
    auto save = button(bottom, "프리셋 저장"), load = button(bottom, "불러오기");
    bottom->addStretch();
    auto cancel = button(bottom, "취소"), applyBtn = button(bottom, "적용"), ok = button(bottom, "확인");
    ok->setObjectName("ok");
    l->addWidget(new QLabel(credit()), 0, Qt::AlignRight);
    QStringList ids;
    auto collect = [](void *p, S s) {
        auto &arr = *static_cast<QStringList *>(p);
        if (!obs_obj_is_private(s) && !arr.contains(uid(s)))
            arr << uid(s);
        return true;
    };
    obs_enum_sources(collect, &ids);
    obs_enum_scenes(collect, &ids);
    ids.removeIf([](const QString &id) { return !allowed(lookup(id), false); });
    bool refreshing = false;
    std::function<void()> redraw;
    redraw = [&] {
        refreshing = true;
        auto &b = draft[n];
        while (tab->count())
            tab->removeTab(0);
        for (auto &x : draft)
            tab->addTab(x.label);
        tab->setCurrentIndex(n);
        name->setText(b.label);
        output->setText(b.out);
        manager->setText(b.manager);
        manager->setVisible(n > 0);
        cap->setVisible(n > 0);
        fill->setEnabled(n > 0);
        groupBox->setCurrentIndex(b.groupNo);
        sync->setChecked(b.sync);
        sizeSync->setChecked(b.inheritSize);
        sizeSync->setEnabled(n>0 && b.sync);
        keep->setChecked(b.keep);
        sync->setEnabled(n > 0);
        keep->setEnabled(n > 0);
        minus->setEnabled(n > 0 && n == int(draft.size()) - 1);
        dup->setEnabled(n > 0 && draft.size() < 8);
        plus->setEnabled(draft.size() < 8);
        table->setRowCount(0);
        table->setRowCount(int(b.cams.size()));
        start->clear();
        for (int col : {2, 3})
            table->setColumnHidden(col, n == 0);
        for (int i = 0; i < int(b.cams.size()); ++i) {
            auto &c = b.cams[i];
            table->setRowHeight(i, 40);
            start->addItem("CAM " + QString::number(i + 1));
            auto number = new QTableWidgetItem("⠿ " + QString::number(i + 1));
            number->setFlags(number->flags() & ~Qt::ItemIsEditable);
            table->setItem(i, 0, number);
            auto pick = new Picker;
            pick->addItem("선택", "");
            for (auto &id : ids) {
                auto s = lookup(id);
                if (s && (n || obs_source_is_scene(s)))
                    pick->addItem(title(s), id);
            }
            pick->setCurrentIndex(qMax(0, pick->findData(c.id)));
            table->setCellWidget(i, 1, pick);
            auto ref = new Picker;
            ref->addItem("원본", "");
            if (n && !c.id.isEmpty()) {
                QStringList seq;
                for (auto &m : draft[0].cams)
                    seq << m.id;
                seq += ids;
                seq.removeDuplicates();
                for (auto &id : seq) {
                    auto s = lookup(id);
                    if (!s || !obs_source_is_scene(s))
                        continue;
                    vector<Ref> matches;
                    scan(sceneOf(s), c.id, matches);
                    for (int k = 0; k < int(matches.size()); ++k) {
                        ref->addItem(title(s) + (matches.size() > 1 ? " #" + QString::number(k + 1) : ""), id);
                        ref->setItemData(ref->count() - 1, k, Qt::UserRole + 1);
                        if (c.ref == id && c.occurrence == k)
                            ref->setCurrentIndex(ref->count() - 1);
                    }
                }
            }
            table->setCellWidget(i, 2, ref);
            auto rot = new QLabel;
            table->setCellWidget(i, 3, rot);
            auto state = new QLabel;
            table->setCellWidget(i, 5, state);
            auto detail = [&, i, rot, state] {
                auto &v = draft[n].cams[i];
                auto refs = v.refs();
                bool valid = v.occurrence >= 0 && v.occurrence < int(refs.size());
                rot->setText(valid ? QString::number(refs[v.occurrence].angle) + "°" : "—");
                const auto &cams=draft[n].cams;
                bool duplicate=std::count_if(cams.begin(),cams.end(),[&](const Cam &x){return x.id==v.id;})>1;
                bool good = allowed(lookup(v.id),n==0) && !duplicate && (!draft[n].sync || v.ref.isEmpty() || valid);
                state->setToolTip(good?"입력 정상":v.id.isEmpty()?"입력 미지정":duplicate?"중복 입력":"소스 또는 기준 장면 확인");
                state->setText(good ? "✔" : "⚠");
                state->setStyleSheet(good ? "color:#29ce92" : "color:orange");
            };
            detail();
            auto alias = new QLineEdit(c.alias);
            alias->setPlaceholderText("카메라 별칭");
            alias->setMaxLength(64);
            table->setCellWidget(i, 4, alias);
            connect(alias, &QLineEdit::textEdited, &dlg, [&, i](QString t) { draft[n].cams[i].alias = t; });
            connect(ref, &QComboBox::currentIndexChanged, &dlg, [&, ref, i, detail] {
                if (refreshing)
                    return;
                auto &v = draft[n].cams[i];
                v.ref = ref->currentData().toString();
                v.raw = v.ref.isEmpty();
                v.occurrence = ref->currentData(Qt::UserRole + 1).toInt();
                detail();
            });
            connect(pick, &QComboBox::currentIndexChanged, &dlg, [&, pick, i] {
                if (refreshing)
                    return;
                auto &v = draft[n].cams[i];
                v.id = pick->currentData().toString();
                v.ref.clear();
                v.raw = false;
                v.occurrence = 0;
                infer(draft);
                QTimer::singleShot(0, &dlg, [&] { redraw(); });
            });
        }
        b.start = qBound(0, b.start, qMax(0, int(b.cams.size()) - 1));
        start->setCurrentIndex(b.start);
        refreshing = false;
    };
    connect(name, &QLineEdit::textEdited, &dlg, [&](QString v) {
        auto &b = draft[n];
        if (b.out == b.label + (n ? " SUB Output" : " PGM Output")) {
            b.out = v + (n ? " SUB Output" : " PGM Output");
            output->setText(b.out);
        }
        if (b.manager == b.label + " Camera Inputs") {
            b.manager = v + " Camera Inputs";
            manager->setText(b.manager);
        }
        b.label = v;
        if (b.wrapperId.isEmpty())
            b.wrap = v + " Copy Output";
        tab->setTabText(n, v);
    });
    connect(output, &QLineEdit::textEdited, &dlg, [&](QString v) { draft[n].out = v; });
    connect(manager, &QLineEdit::textEdited, &dlg, [&](QString v) { draft[n].manager = v; });
    connect(groupBox, &QComboBox::currentIndexChanged, &dlg, [&](int g) {
        if (!refreshing)
            draft[n].groupNo = g;
    });
    connect(sizeSync,&QCheckBox::toggled,&dlg,[&](bool v){if(!refreshing) draft[n].inheritSize=v;});
    connect(sync, &QCheckBox::toggled, &dlg, [&](bool v) {
        sizeSync->setEnabled(n>0 && v);
        if (!refreshing)
            draft[n].sync = v;
    });
    connect(keep, &QCheckBox::toggled, &dlg, [&](bool v) {
        if (!refreshing)
            draft[n].keep = v;
    });
    connect(start, &QComboBox::currentIndexChanged, &dlg, [&](int k) {
        if (!refreshing)
            draft[n].start = k;
    });
    connect(tab, &QTabBar::currentChanged, &dlg, [&](int k) {
        if (!refreshing && k >= 0) {
            n = k;
            redraw();
        }
    });
    auto click = [&](QPushButton *btn, std::function<void()> f) { connect(btn, &QPushButton::clicked, &dlg, f); };
    click(plus, [&] {
        draft.emplace_back(int(draft.size()) + 1);
        n = int(draft.size()) - 1;
        draft[n].cams.resize(draft[0].cams.size());
        redraw();
    });
    click(dup, [&] {
        Bank b(int(draft.size()) + 1);
        b.cams = draft[n].cams;
        b.start = draft[n].start;
        b.groupNo = draft[n].groupNo;
        b.sync = draft[n].sync;
        b.inheritSize = draft[n].inheritSize;
        b.keep = draft[n].keep;
        for (auto &c : b.cams)
            c.group.clear();
        draft.push_back(b);
        n = int(draft.size()) - 1;
        redraw();
    });
    click(minus, [&] {
        draft.pop_back();
        --n;
        redraw();
    });
    click(add, [&] {
        if (draft[n].cams.size() < 16)
            draft[n].cams.emplace_back();
        redraw();
    });
    click(del, [&] {
        int k = table->currentRow();
        auto &cs = draft[n].cams;
        if (k >= 0 && cs.size() > 2)
            cs.erase(cs.begin() + k);
        redraw();
    });
    table->moveRow = [&](int a, int b) {
        auto &cs = draft[n].cams;
        if (a < 0 || b < 0 || b >= int(cs.size()))
            return;
        auto c = cs[a];
        cs.erase(cs.begin() + a);
        cs.insert(cs.begin() + b, c);
        redraw();
        table->selectRow(b);
    };
    click(up, [&] { table->moveRow(table->currentRow(), table->currentRow() - 1); });
    click(down, [&] { table->moveRow(table->currentRow(), table->currentRow() + 1); });
    click(fill, [&] {
        auto cs = draft[n].cams;
        cs.resize(draft[0].cams.size());
        for (int k = 0; k < int(cs.size()); ++k) {
            auto id = draft[0].cams[k].id;
            auto s = lookup(id);
            QStringList list, labels;
            sj::children(sceneOf(s), list);
            if (list.empty()) {
                message->setText("ME1 CAM " + QString::number(k + 1) + " 입력 확인");
                return;
            }
            for (auto &t : list)
                labels << title(lookup(t));
            int idx = 0;
            if (list.size() > 1) {
                bool chosen = false;
                auto t = QInputDialog::getItem(&dlg, "카메라 선택", title(s), labels, 0, false, &chosen);
                if (!chosen)
                    return;
                idx = int(labels.indexOf(t));
            }
            cs[k].id = list[idx];
            cs[k].ref = id;
            cs[k].raw = false;
            cs[k].occurrence = 0;
        }
        draft[n].cams = cs;
        redraw();
    });
    click(save, [&] {
        auto file = QFileDialog::getSaveFileName(&dlg, "프리셋 저장", "SJ-Controller.json", "JSON (*.json)");
        if (file.isEmpty())
            return;
        QSaveFile f(file);
        auto bytes = QJsonDocument(encode(draft)).toJson();
        if (!f.open(QIODevice::WriteOnly) || f.write(bytes) != bytes.size() || !f.commit())
            message->setText("저장 실패");
    });
    click(load, [&] {
        QFile f(QFileDialog::getOpenFileName(&dlg, "프리셋 불러오기", {}, "JSON (*.json)"));
        if (!f.open(QIODevice::ReadOnly))
            return;
        auto bs = decode(QJsonDocument::fromJson(f.read(1048576)).array());
        if (bs.empty() || bs.size() > 8 ||
            std::any_of(bs.begin(), bs.end(), [](auto &b) { return b.cams.size() > 16 || b.cams.size() < 2; })) {
            message->setText("프리셋 확인 필요");
            return;
        }
        for (size_t i = 0; i < bs.size(); ++i) {
            auto &b = bs[i];
            Bank base = i < banks.size() ? banks[i] : Bank(int(i + 1));
            b.outputId = base.outputId;
            b.wrapperId = base.wrapperId;
            b.baseId = base.baseId;
            b.managerId = base.managerId;
            b.wrap = base.wrap;
            for (auto &c : b.cams)
                if (std::none_of(base.cams.begin(), base.cams.end(), [&](auto &t) { return t.group == c.group; }))
                    c.group.clear();
        }
        draft = bs;
        n = 0;
        redraw();
    });
    auto commit = [&] {
        infer(draft);
        QStringList issues;
        for(int bank=0;bank<int(draft.size());++bank){
            const auto &b=draft[bank];
            QSet<QString> used;
            for(int idx=0;idx<int(b.cams.size());++idx){
                const auto &c=b.cams[idx];
                auto input=lookup(c.id);
                QString why;
                if(!allowed(input,bank==0) || obs_source_removed(input)) why="입력 누락 또는 사용할 수 없는 소스";
                else if(used.contains(c.id)) why="중복 입력";
                else if(bank && b.sync && !c.ref.isEmpty() && (c.occurrence<0 || c.occurrence>=int(c.refs().size()))) why="기준 장면 확인";
                used.insert(c.id);
                if(!why.isEmpty())issues<<QString("ME%1 CAM %2 · %3").arg(bank+1).arg(idx+1).arg(why);
            }
        }
        if(!issues.empty()){
            message->setText(issues.first());
            QMessageBox::warning(&dlg,"적용 전 입력 확인",issues.join("\n"));
            return false;
        }
        bool old = independent;
        auto before = snapshot();
        independent = keysBox->isChecked();
        if (!apply(draft, false, false)) {
            independent = old;
            message->setText(error);
            return false;
        }
        remember(before);
        draft = wanted.empty() ? banks : wanted;
        message->setText(status->text());
        redraw();
        obs_frontend_save();
        return true;
    };
    click(applyBtn, [&] { commit(); });
    click(ok, [&] {
        if (commit())
            dlg.accept();
    });
    click(cancel, [&] { dlg.reject(); });
    saveKeys();
    QMap<QString, QString> used;
    QStringList overlaps;
    for (auto &key : keys)
        for (auto entry : bindings[key->name].toArray()) {
            auto x = entry.toObject();
            auto code = str(x, "key");
            if (code.isEmpty() || code == "OBS_KEY_NONE")
                continue;
            for (QString mod : QStringList{"shift", "control", "alt", "command"})
                if (x[mod].toBool())
                    code = mod + "+" + code;
            if (used.contains(code) && used[code] != key->name)
                overlaps << code;
            used[code] = key->name;
        }
    if (!overlaps.empty())
        message->setText("단축키 중복 · " + overlaps.join(", "));
    redraw();
    dlg.exec();
    editor = nullptr;
}

void Controller::saveKeys() {
    for (auto &k : keys) {
        OBSDataArrayAutoRelease a = obs_hotkey_save(k->id);
        OBSDataAutoRelease d = obs_data_create();
        obs_data_set_array(d, "bindings", a);
        bindings[k->name] = json(d)["bindings"];
    }
}
void Controller::clearKeys() {
    for (auto &k : keys)
        obs_hotkey_unregister(k->id);
    keys.clear();
}
void Controller::registerKeys() {
    saveKeys();
    clearKeys();
    auto addKey = [this](QString name, int n, int i, QString desc) {
        auto k = std::make_unique<Key>();
        k->owner = this;
        k->name = name;
        k->bank = n;
        k->index = i;
        k->id = obs_hotkey_register_frontend(("camera_mix_hybrid." + name).toUtf8(),
                                             ("SJ-Controller · " + desc).toUtf8(),
                                             [](void *p, obs_hotkey_id, obs_hotkey_t *, bool pressed) {
                                                 if (!pressed)
                                                     return;
                                                 auto &key = *static_cast<Key *>(p);
                                                 QMetaObject::invokeMethod(
                                                     key.owner,
                                                     [o = key.owner, n = key.bank, i = key.index] {
                                                         if (!o->active || o->legacy || o->editor)
                                                             return;
                                                         if (i < 0)
                                                             o->mode(i == -2);
                                                         else
                                                             o->selectCam(n, i);
                                                     },
                                                     Qt::QueuedConnection);
                                             },
                                             k.get());
        if (bindings[name].isArray()) {
            OBSDataAutoRelease d =
                obs_data_create_from_json(QJsonDocument(J{{"keys", bindings[name]}}).toJson().constData());
            OBSDataArrayAutoRelease a = obs_data_get_array(d, "keys");
            obs_hotkey_load(k->id, a);
        }
        keys.push_back(std::move(k));
    };
    for (int g = 1; g <= 4; ++g)
        if (groupMask(g)) {
            int count = 16;
            for (auto &b : banks)
                if (b.groupNo == g)
                    count = qMin(count, int(b.cams.size()));
            for (int i = 0; i < count; ++i)
                addKey("group" + QString::number(g) + "_camera_" + QString::number(i + 1), -1 - g, i,
                       "그룹 " + QString("ABCD").mid(g - 1, 1) + " CAM " + QString::number(i + 1));
        }
    int common = 16;
    for (auto &b : banks)
        common = qMin(common, int(b.cams.size()));
    for (int n = -1; n < (independent ? int(banks.size()) : 0); ++n) {
        QString prefix = n < 0 ? "" : "me" + QString::number(n + 1) + "_",
                desc = n < 0 ? "연동 " : banks[n].label + " ";
        for (int i = 0; i < (n < 0 ? common : int(banks[n].cams.size())); ++i)
            addKey(prefix + "camera_" + QString::number(i + 1), n, i, desc + "CAM " + QString::number(i + 1));
        for (int i = 1; i <= 2; ++i)
            addKey(n < 0 ? (i == 1 ? "mode_cut" : "mode_mix") : prefix + (i == 1 ? "cut" : "mix"), n, -i,
                   desc + (i == 1 ? "CUT" : "MIX"));
    }
}
QString keyText(J j) {
    auto name = str(j, "key");
    if (name.isEmpty() || name == "OBS_KEY_NONE")
        return {};
    QStringList parts;
    for (auto mod : QStringList{"control", "alt", "shift", "command"})
        if (j[mod].toBool())
            parts << (mod == "control" ? "Ctrl" : mod == "command" ? "Win" : mod == "shift" ? "Shift" : "Alt");
    parts << name.mid(8);
    return parts.join("+");
}
struct Capture : QPushButton {
    A values;
    std::function<void()> updateConflicts;
    bool recording = false;
    void showKeys() {
        QStringList list;
        for (auto val : values) {
            auto code = keyText(val.toObject());
            if (!code.isEmpty())
                list << code;
        }
        setText(list.empty() ? QString("—") : list.join(" / "));
        setToolTip(text());
        recording = false;
    }
    Capture(A a) : values(a) {
        setAutoDefault(false);
        showKeys();
        connect(this, &QPushButton::clicked, this, [this] {
            setFocus();
            recording = true;
            setText("키 입력…");
        });
    }
    void focusOutEvent(QFocusEvent *e) override {
        showKeys();
        QPushButton::focusOutEvent(e);
    }
    void keyPressEvent(QKeyEvent *e) override {
        if (!recording) {
            QPushButton::keyPressEvent(e);
            return;
        }
        e->accept();
        auto k = e->key();
        if (k == Qt::Key_Escape) {
            showKeys();
            return;
        }
        if (k == Qt::Key_Control || k == Qt::Key_Shift || k == Qt::Key_Alt || k == Qt::Key_Meta ||
            e->isAutoRepeat())
            return;
        if (k == Qt::Key_Delete || k == Qt::Key_Backspace)
            values = A{};
        else {
            auto code = obs_key_from_virtual_key(int(e->nativeVirtualKey()));
            if (code == OBS_KEY_NONE)
                return;
            auto m = e->modifiers();
            values = A{J{{"key", obs_key_to_name(code)},
                         {"control", bool(m & Qt::ControlModifier)},
                         {"alt", bool(m & Qt::AltModifier)},
                         {"shift", bool(m & Qt::ShiftModifier)},
                         {"command", bool(m & Qt::MetaModifier)}}};
        }
        showKeys();
        updateConflicts();
    }
};
void Controller::shortcuts() {
    if (locked || legacy || editor || engines.empty())
        return;
    saveKeys();
    QDialog dlg(this);
    editor = &dlg;
    dlg.setWindowTitle("SJ-Controller · 카메라 단축키");
    dlg.resize(qMin(1450, screen()->availableGeometry().width() - 32),
               qMin(720, screen()->availableGeometry().height() - 60));
    auto l = new QVBoxLayout(&dlg);
    auto note = new QLabel("셀 클릭 후 키 입력   ·   Delete 해제   ·   Esc 취소   ·   주황색은 중복");
    l->addWidget(note);
    auto table = new QTableWidget(16, 0);
    l->addWidget(table);
    table->setSelectionMode(QAbstractItemView::NoSelection);
    table->setHorizontalScrollMode(QAbstractItemView::ScrollPerPixel);
    QMap<QString, Capture *> cells;
    QStringList titles;
    auto column = [&](QString label, QString prefix, int count) {
        int col = table->columnCount();
        table->insertColumn(col);
        titles << label;
        table->setColumnWidth(col, 108);
        for (int i = 0; i < count; ++i) {
            auto name = prefix + "camera_" + QString::number(i + 1);
            auto cell = new Capture(bindings[name].toArray());
            cells.insert(name, cell);
            table->setCellWidget(i, col, cell);
        }
    };
    int common = 16, maxCam = 0;
    for (auto &b : banks) {
        common = qMin(common, int(b.cams.size()));
        maxCam = qMax(maxCam, int(b.cams.size()));
    }
    column("전체", "", common);
    for (int g = 1; g <= 4; ++g)
        if (groupMask(g)) {
            int size = 16;
            for (auto &b : banks)
                if (b.groupNo == g)
                    size = qMin(size, int(b.cams.size()));
            column("그룹 " + QString("ABCD").mid(g - 1, 1), "group" + QString::number(g) + "_", size);
        }
    for (int i = 0; i < int(banks.size()); ++i)
        column(banks[i].label, "me" + QString::number(i + 1) + "_", int(banks[i].cams.size()));
    table->setHorizontalHeaderLabels(titles);
    table->setRowCount(maxCam);
    table->horizontalHeader()->setMinimumSectionSize(93);
    table->horizontalHeader()->setSectionResizeMode(QHeaderView::Stretch);
    table->setStyleSheet(
        "QTableCornerButton::section{background:#333b48;} QPushButton{font-size:12px;padding:2px;}");
    dlg.resize(qMin(dlg.width(), qMax(760, int(titles.size()) * 115 + 105)),
               qMin(dlg.height(), 190 + maxCam * 36));
    for (int i = 0; i < maxCam; ++i) {
        table->setVerticalHeaderItem(i, new QTableWidgetItem("CAM " + QString::number(i + 1)));
        table->setRowHeight(i, 33);
    }
    struct Others {
        QSet<obs_hotkey_id> ours;
        QSet<QString> codes;
    } other;
    for (auto &k : keys)
        if (cells.contains(k->name))
            other.ours.insert(k->id);
    obs_enum_hotkey_bindings(
        [](void *p, size_t, obs_hotkey_binding_t *b) {
            auto &o = *static_cast<Others *>(p);
            if (o.ours.contains(obs_hotkey_binding_get_hotkey_id(b)))
                return true;
            auto c = obs_hotkey_binding_get_key_combination(b);
            o.codes.insert(keyText(J{{"key", obs_key_to_name(c.key)},
                                     {"control", bool(c.modifiers & INTERACT_CONTROL_KEY)},
                                     {"shift", bool(c.modifiers & INTERACT_SHIFT_KEY)},
                                     {"alt", bool(c.modifiers & INTERACT_ALT_KEY)},
                                     {"command", bool(c.modifiers & INTERACT_COMMAND_KEY)}}));
            return true;
        },
        &other);
    auto bottom = line(l);
    auto individual = new QCheckBox("ME별 키 활성화");
    individual->setChecked(independent);
    bottom->addWidget(individual);
    bottom->addSpacing(20);
    auto statusText = new QLabel;
    bottom->addWidget(statusText);
    bottom->addStretch();
    auto cancel = button(bottom, "취소"), ok = button(bottom, "일괄 적용");
    auto check = [&] {
        QMap<QString, int> counts;
        for (auto &c : other.codes)
            counts[c] = 1;
        for (auto *cell : cells)
            for (auto v : cell->values)
                ++counts[keyText(v.toObject())];
        int conflicts = 0;
        for (auto *cell : cells) {
            bool bad = false;
            for (auto v : cell->values) {
                auto code = keyText(v.toObject());
                if (!code.isEmpty() && counts[code] > 1)
                    bad = true;
            }
            cell->setStyleSheet(bad ? "border:2px solid orange;color:orange" : "");
            conflicts += bad;
        }
        statusText->setText(conflicts ? QString("중복 %1칸 · OBS 설정 포함").arg(conflicts) : "중복 없음");
        ok->setEnabled(!conflicts);
    };
    for (auto it = cells.begin(); it != cells.end(); ++it)
        it.value()->updateConflicts = [&, me = it.key().startsWith("me")] {
            if (me)
                individual->setChecked(true);
            check();
        };
    check();
    connect(cancel, &QPushButton::clicked, &dlg, &QDialog::reject);
    connect(ok, &QPushButton::clicked, &dlg, [&] {
        auto before = snapshot();
        remember(before);
        clearKeys();
        independent = individual->isChecked();
        for (auto it = cells.begin(); it != cells.end(); ++it)
            bindings[it.key()] = it.value()->values;
        registerKeys();
        obs_frontend_save();
        dlg.accept();
    });
    l->addWidget(new QLabel(credit()), 0, Qt::AlignRight);
    dlg.exec();
    editor = nullptr;
}
void Controller::preferences() {
    if (locked || legacy || editor)
        return;
    QDialog dlg(this);
    editor = &dlg;
    dlg.setWindowTitle("SJ-Controller · 운용 도구");
    dlg.resize(550, 480);
    auto l = new QVBoxLayout(&dlg);
    auto form = new QFormLayout;
    l->addLayout(form);
    auto choice = new QComboBox;
    choice->addItems({"경고 끄기", "경고 표시", "이상 입력 전환 차단"});
    choice->setCurrentIndex(safety);
    form->addRow("신호 확인", choice);
    auto automatic = new QCheckBox("누락된 ME 연결 자동 복구");
    automatic->setChecked(autoRepair);
    form->addRow(automatic);
    auto spin = [&](QString caption, int lo, int hi, int v) {
        auto box = new QSpinBox;
        box->setRange(lo, hi);
        box->setValue(v);
        form->addRow(caption, box);
        return box;
    };
    auto cols = spin("소형 · 한 줄 버튼", 2, 8, compactCols), heightOpt = spin("버튼 높이", 28, 72, compactHeight),
         fontOpt = spin("글자 크기", 10, 22, compactFont);
    auto labels = new QCheckBox("소형 모드 카메라 이름");
    labels->setChecked(showNames);
    form->addRow(labels);
    auto deckBox = new QCheckBox("Stream Deck · 이 PC");
    deckBox->setChecked(deckEnabled);
    form->addRow(deckBox);
    auto enable = new QCheckBox("OBS WebSocket 외부 제어 허용");
    enable->setChecked(remote);
    form->addRow(enable);
    auto actions = line(l);
    auto repairBtn = button(actions, "연결 복구"), hot = button(actions, "단축키 관리");
    auto row = line(l);
    auto history = new QComboBox;
    row->addWidget(history, 1);
    for (auto v : backups) {
        auto j = v.toObject();
        history->addItem(str(j, "time") + " · ME " + QString::number(j["banks"].toArray().size()));
    }
    auto rollback = button(row, "설정 복원");
    rollback->setEnabled(!backups.empty());
    auto text = new QLabel;
    text->setWordWrap(true);
    l->addWidget(text);
    QStringList issues;
    for (int i = 0; i < int(engines.size()); ++i)
        if (broken(i))
            issues << banks[i].label;
    for (auto it = alarms.begin(); it != alarms.end(); ++it)
        issues << banks[it.key() / 16].label + " CAM " + QString::number(it.key() % 16 + 1) + " " + it.value();
    text->setText(issues.empty() ? status->text() : issues.mid(0, 6).join(" · "));
    auto footer = line(l);
    footer->addWidget(new QLabel(credit()));
    footer->addStretch();
    auto cancel = button(footer, "취소"), ok = button(footer, "적용");
    connect(cancel, &QPushButton::clicked, &dlg, &QDialog::reject);
    hot->setEnabled(!engines.empty());
    connect(hot, &QPushButton::clicked, &dlg, [&] { dlg.done(7); });
    connect(repairBtn, &QPushButton::clicked, &dlg, [&] {
        text->setText(repair() ? status->text() : error.isEmpty() ? "입력 및 전환 상태 확인" : error);
    });
    connect(rollback, &QPushButton::clicked, &dlg, [&] {
        if (QMessageBox::question(&dlg, "설정 복원", history->currentText() + " 설정을 복원할까요?") !=
            QMessageBox::Yes)
            return;
        if (restoreBackup(history->currentIndex()))
            dlg.accept();
        else
            text->setText(error.isEmpty() ? "전환 및 교체 완료 후 복원하세요" : error);
    });
    connect(ok, &QPushButton::clicked, &dlg, [&] {
        remember(snapshot());
        safety = choice->currentIndex();
        autoRepair = automatic->isChecked();
        compactCols = cols->value();
        compactHeight = heightOpt->value();
        compactFont = fontOpt->value();
        showNames = labels->isChecked();
        remote = enable->isChecked();
        setDeck(deckBox->isChecked());
        paintBanks();
        obs_frontend_save();
        dlg.accept();
    });
    auto action = dlg.exec();
    editor = nullptr;
    if (action == 7)
        shortcuts();
}
void Controller::handleRemote() {
    QList<J> batch;
    {
        QMutexLocker guard(&bus.mutex);
        if (!remote) {
            bus.enabled = false;
            bus.queue.clear();
            return;
        }
        batch.swap(bus.queue);
    }
    for (auto cmd : batch) {
        lastSeq = cmd["sequence"].toInt();
        lastOk = execute(cmd);
    }
    auto bytes = QJsonDocument(state()).toJson(QJsonDocument::Compact);
    QMutexLocker guard(&bus.mutex);
    bus.state = bytes;
    bus.enabled = true;
}
static QPointer<Controller> dock;
static J pendingConfig, oldConfig;
static bool scriptPresent = false;
void saveLoad(obs_data_t *d, bool saving, void *) {
    if (!dock)
        return;
    auto &o = *dock;
    if (!saving) {
        OBSDataAutoRelease config = obs_data_get_obj(d, storeKey);
        pendingConfig = json(config);
        scriptPresent = false;
        oldConfig = {};
        OBSDataArrayAutoRelease scripts = obs_data_get_array(d, "scripts-tool");
        for (size_t i = 0; i < obs_data_array_count(scripts); ++i) {
            OBSDataAutoRelease entry = obs_data_array_item(scripts, i);
            if (QString::fromUtf8(obs_data_get_string(entry, "path"))
                    .endsWith("camera-mix-hybrid.lua", Qt::CaseInsensitive)) {
                scriptPresent = true;
                OBSDataAutoRelease settings = obs_data_get_obj(entry, "settings");
                oldConfig = json(settings);
            }
        }
        return;
    }
    if (o.active && !o.legacy && !o.banks.empty() && o.engines.size() == o.banks.size()) {
        pendingConfig = o.snapshot();
        pendingConfig["backups"] = o.backups;
        pendingConfig["locked"] = o.locked;
        pendingConfig["remote"] = o.remote;
        pendingConfig["deck"] = o.deckEnabled;
    }
    if (!pendingConfig.isEmpty()) {
        OBSDataAutoRelease data = obs_data_create_from_json(QJsonDocument(pendingConfig).toJson().constData());
        obs_data_set_obj(d, storeKey, data);
    }
}
void restore() {
    if (!dock || dock->active)
        return;
    auto &o = *dock;
    o.active = true;
    o.legacy = scriptPresent;
    if (scriptPresent) {
        o.gear->setDisabled(true);
        o.tools->setDisabled(true);
        o.report("기존 Lua 등록 해제 후 OBS 재시작 · 설정 백업 유지");
        return;
    }
    if (pendingConfig.isEmpty() && oldConfig.isEmpty())
        obs_enum_sources(
            [](void *, S s) {
                if (strcmp(obs_source_get_unversioned_id(s), typeId) || !flag(s, "camera_mix_hybrid_output"))
                    return true;
                OBSDataAutoRelease priv = obs_source_get_private_settings(s);
                OBSDataAutoRelease saved = obs_data_get_obj(priv, "sunjoo_controller_v1");
                oldConfig = json(saved);
                return oldConfig.isEmpty();
            },
            nullptr);
    bool native = !pendingConfig.isEmpty();
    auto d = native ? pendingConfig : oldConfig;
    o.independent = native ? d["independent"].toBool(true) : d["independent_hotkeys"].toBool(d.isEmpty());
    o.options(d);
    o.setDeck(native && d["deck"].toBool());
    o.remote = native && d["remote"].toBool();
    o.backups = d["backups"].toArray();
    while (o.backups.size() > 5)
        o.backups.removeLast();
    o.retired = d["retired"].toObject();
    o.bindings = d["hotkeys"].toObject();
    if (!native)
        for (auto it = d.begin(); it != d.end(); ++it)
            if (it.key().startsWith("hotkey_"))
                o.bindings[it.key().mid(7)] = it.value();
    o.lock->setChecked(d["locked"].toBool());
    o.gear->setDisabled(o.locked);
    o.tools->setDisabled(o.locked);
    o.link->setChecked(d["linked"].toBool());
    o.mode(native ? d["mix"].toBool(true) : str(d, "mode", "MIX") == "MIX");
    o.duration->setValue(d[native ? "ms" : "duration"].toInt(200));
    auto bs = native ? decode(d["banks"].toArray()) : migrate(d);
    for (auto &b : bs) {
        if (auto s = lookup(b.outputId))
            b.out = title(s);
        if (auto s = lookup(b.managerId))
            b.manager = title(s);
        if (auto s = lookup(b.wrapperId))
            b.wrap = title(s);
    }
    if (!bs.empty() && !o.apply(bs, true)) {
        o.banks = bs;
        o.lock->setChecked(false);
    }
    if (bs.empty())
        o.report("설정에서 카메라를 추가하세요");
    o.timer.start(40);
}
#ifdef SJ_QA
#include "native-test.inc"
#endif
void events(enum obs_frontend_event event, void *) {
    if (!dock)
        return;
    if (event == OBS_FRONTEND_EVENT_SCENE_COLLECTION_CLEANUP || event == OBS_FRONTEND_EVENT_EXIT) {
        dock->reset();
        dock->paintBanks();
        pendingConfig = {};
        oldConfig = {};
        scriptPresent = false;
    }
    if (event == OBS_FRONTEND_EVENT_FINISHED_LOADING || event == OBS_FRONTEND_EVENT_SCENE_COLLECTION_CHANGED) {
        QTimer::singleShot(0, dock, restore);
#ifdef SJ_QA
        if (event == OBS_FRONTEND_EVENT_FINISHED_LOADING && qEnvironmentVariableIsSet("SJ_NATIVE_QA"))
            QTimer::singleShot(1400, dock, runTest);
#endif
    }
}
void install() {
    if (!obs_frontend_get_main_window())
        return;
    dock = new Controller;
    if (!obs_frontend_add_dock_by_id("sj-controller", "SJ-Controller", dock)) {
        delete dock;
        return;
    }
    obs_frontend_add_save_callback(saveLoad, nullptr);
    obs_frontend_add_event_callback(events, nullptr);
}
void uninstall() {
    bus.reset();
    obs_frontend_remove_save_callback(saveLoad, nullptr);
    obs_frontend_remove_event_callback(events, nullptr);
    if (dock) {
        dock->reset();
        obs_frontend_remove_dock("sj-controller");
    }
}
} // namespace sj

#pragma once
#include <QComboBox>
#include <QFrame>
#include <QKeyEvent>
#include <QLabel>
#include <QLineEdit>
#include <QListView>
#include <QScreen>
#include <QSortFilterProxyModel>
#include <QVBoxLayout>
#include <algorithm>

#include <QApplication>
#include <QMouseEvent>
#include <QPointer>
namespace link_ui {
// Filter an independent view so typing never changes the saved UUID.
class SearchPopup final : public QObject {
    QComboBox *box_;
    QPointer<QFrame> popup_ = new QFrame(box_, Qt::Popup);
    QLineEdit *search_ = new QLineEdit(popup_);
    QListView *list_ = new QListView(popup_);
    QLabel *empty_ = new QLabel(QStringLiteral("검색 결과 없음"), popup_);
    QSortFilterProxyModel *filter_ = new QSortFilterProxyModel(popup_);

    void highlight(int row)
    {
        const auto index = filter_->index(row, 0);
        list_->setCurrentIndex(index);
        if (index.isValid()) list_->scrollTo(index);
        empty_->setVisible(!filter_->rowCount());
        list_->setVisible(filter_->rowCount() > 0);
    }
    void choose(const QModelIndex &index)
    {
        const auto original = filter_->mapToSource(index);
        if (!original.isValid()) return;
        const int row = original.row();
        hidePopup();
        box_->setFocus();
        box_->setCurrentIndex(row);
    }
    bool eventFilter(QObject *obj, QEvent *event) override
    {
        if (obj == popup_ && event->type() == QEvent::Hide)
            box_->hidePopup();
        if ((obj == search_ || obj == list_) && event->type() == QEvent::KeyPress) {
            auto *key = static_cast<QKeyEvent *>(event);
            switch (key->key()) {
            case Qt::Key_Escape: hidePopup(); box_->setFocus(); return true;
            case Qt::Key_Return:
            case Qt::Key_Enter: choose(list_->currentIndex()); return true;
            case Qt::Key_Up:
            case Qt::Key_Down:
                if (filter_->rowCount())
                    highlight(std::clamp(list_->currentIndex().row() + (key->key() == Qt::Key_Up ? -1 : 1),
                                         0, filter_->rowCount() - 1));
                return true;
            }
        }
        return QObject::eventFilter(obj, event);
    }
public:
    SearchPopup(QComboBox *box, const QString &hint) : QObject(box), box_(box)
    {
        popup_->setFrameShape(QFrame::StyledPanel);
        popup_->setAttribute(Qt::WA_NoMouseReplay);
        auto *layout = new QVBoxLayout(popup_);
        layout->setContentsMargins(6,6,6,6);
        layout->addWidget(search_);
        layout->addWidget(list_, 1);
        layout->addWidget(empty_, 1);
        empty_->setAlignment(Qt::AlignCenter);
        search_->setPlaceholderText(hint);
        search_->setClearButtonEnabled(true);
        filter_->setSourceModel(box_->model());
        filter_->setFilterCaseSensitivity(Qt::CaseInsensitive);
        list_->setModel(filter_);
        list_->setEditTriggers(QAbstractItemView::NoEditTriggers);
        list_->setUniformItemSizes(true);
        search_->installEventFilter(this);
        list_->installEventFilter(this);
        popup_->installEventFilter(this);
        connect(search_, &QLineEdit::textChanged, this, [this](const QString &query) {
            filter_->setFilterFixedString(query.trimmed());
            highlight(query.trimmed().isEmpty() ? box_->currentIndex() : 0);
        });
        connect(list_, &QListView::clicked, this, &SearchPopup::choose);
    }
    ~SearchPopup() override { delete popup_.data(); }
    void showPopup()
    {
        if (!box_->isEnabled()) return;
        search_->clear();
        highlight(box_->currentIndex());
        const QRect area = box_->screen()->availableGeometry();
        const QPoint top = box_->mapToGlobal(QPoint(0,0));
        const int below = area.bottom()+1-top.y()-box_->height();
        const int above = top.y()-area.top();
        const int w = std::min(area.width(), std::max(box_->width(), 310));
        const int h = std::min(std::max(above,below), search_->sizeHint().height()+24+
                               std::clamp(box_->count(),3,12)*std::max(24,list_->sizeHintForRow(0)));
        popup_->setGeometry(std::clamp(top.x(),area.left(),area.right()+1-w),
                            below >= h ? top.y()+box_->height() : top.y()-h, w, h);
        popup_->show();
        list_->scrollTo(list_->currentIndex());
        search_->setFocus(Qt::PopupFocusReason);
    }
    void hidePopup()
    {
        popup_->hide();
        box_->hidePopup();
    }
};
class PickerFilter final : public QObject {
    QPointer<QComboBox> owner_;
    QPointer<SearchPopup> popup_;
public:
    bool eventFilter(QObject *obj, QEvent *event) override
    {
        if (event->type() == QEvent::MouseButtonPress) {
            if (static_cast<QMouseEvent *>(event)->button() != Qt::LeftButton) return false;
        } else if (event->type() == QEvent::KeyPress) {
            const auto key = static_cast<QKeyEvent *>(event)->key();
            if (key != Qt::Key_F4 && key != Qt::Key_Space && key != Qt::Key_Down &&
                key != Qt::Key_Return && key != Qt::Key_Enter) return false;
        } else return false;
        auto *box = qobject_cast<QComboBox *>(obj);
        if (!box || !box->isEnabled()) return false;
        const auto hint = box->toolTip();
        if (hint != QStringLiteral("OBS Link · 장면 검색") &&
            hint != QStringLiteral("OBS Link · 소스 / 장면 검색")) return false;
        if (owner_ != box || !popup_) {
            delete popup_.data();
            owner_ = box;
            popup_ = new SearchPopup(box, hint.section(QStringLiteral(" · "), 1));
        }
        popup_->showPopup();
        return true;
    }
    ~PickerFilter() override { delete popup_.data(); }
};
}

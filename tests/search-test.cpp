#include "search-popup.hpp"
#include <QApplication>
#define CHECK(x) do { if (!(x)) return __LINE__; } while (false)
int main(int argc, char **argv)
{
    QApplication app(argc,argv);
    link_ui::PickerFilter filter;
    app.installEventFilter(&filter);
    QComboBox box;
    box.setToolTip(QStringLiteral("OBS Link · 소스 / 장면 검색"));
    auto open = [&] {
        QMouseEvent click(QEvent::MouseButtonPress,QPointF(3,3),QPointF(3,3),
                          Qt::LeftButton,Qt::LeftButton,Qt::NoModifier);
        QApplication::sendEvent(&box,&click);
    };
    box.addItem("Auto", "");
    box.addItem("Left CAM", "left");
    box.addItem("cam2", "right");
    box.addItem(QStringLiteral("무대 [1]"), "stage");
    box.setCurrentIndex(3);
    box.show();
    open();
    app.processEvents();
    auto *popup = QApplication::activePopupWidget();
    CHECK(popup);
    auto *edit = popup->findChild<QLineEdit *>();
    auto *list = popup->findChild<QListView *>();
    CHECK(edit && list && edit->y() < list->y());
    auto key = [&](int k) { QKeyEvent e(QEvent::KeyPress,k,Qt::NoModifier); QApplication::sendEvent(edit,&e); };
    edit->setText("cam");
    CHECK(list->model()->rowCount()==2 && box.currentData()=="stage");
    key(Qt::Key_Down); key(Qt::Key_Return);
    CHECK(box.currentData()=="right" && !popup->isVisible());
    open();
    CHECK(edit->text().isEmpty() && list->model()->rowCount()==4);
    edit->setText("no such source"); key(Qt::Key_Return);
    CHECK(popup->isVisible() && list->model()->rowCount()==0);
    edit->setText(QStringLiteral("무대 ["));
    CHECK(list->model()->rowCount()==1);
    key(Qt::Key_Escape);
    CHECK(!popup->isVisible() && box.currentData()=="right");
    open();
    edit->setText("left");
    list->clicked(list->model()->index(0,0));
    CHECK(box.currentData()=="left");
    return 0;
}

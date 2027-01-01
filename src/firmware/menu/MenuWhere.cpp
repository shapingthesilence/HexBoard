#include "MenuWhere.h"

#include "../FirmwareModule.h"
#include "../hardware/GridState.h"
#include "../midi/MidiTransport.h"
#include "MenuAndDisplay.h"
#include "VirtualListMenu.h"

namespace {
// GEM keeps the value being edited, and an item's option list, to itself.
// A member pointer named through a derived class reads them without changing
// the library.
struct MenuPeek : GEM_u8g2 {
  using GEM_u8g2::_valueSelectNum;
  using GEM_u8g2::_valueString;
};
struct ItemPeek : GEMItem {
  using GEMItem::select;
};

void copyText(char* out, size_t size, const char* text) {
  snprintf(out, size, "%s", text ? text : "");
}

void itemValue(GEMItem& item, bool editing, char* out, size_t size) {
  out[0] = '\0';
  if (item.getType() != GEM_ITEM_VAL) {
    return;
  }
  void* variable = item.getLinkedVariablePointer();
  const int tried = menu.*(&MenuPeek::_valueSelectNum);
  switch (item.getLinkedType()) {
    case GEM_VAL_BOOL:
      copyText(out, size, *static_cast<bool*>(variable) ? "On" : "Off");
      break;
    case GEM_VAL_SELECT: {
      GEMSelect* select = item.*(&ItemPeek::select);
      if (select) {
        copyText(out, size, editing ? select->getOptionNameByIndex(tried) : select->getSelectedOptionName(variable));
      }
      break;
    }
    case GEM_VAL_SPINNER: {
      GEMSpinner* spinner = item.getSpinner();
      if (spinner) {
        char text[GEM_STR_LEN] = {};
        GEMSpinnerValue shown =
          spinner->getOptionNameByIndex(variable, editing ? tried : spinner->getSelectedOptionNum(variable));
        spinner->optionNameToCharBuffer(shown, text);
        copyText(out, size, text);
      }
      break;
    }
    case GEM_VAL_INTEGER:
      if (editing) copyText(out, size, menu.*(&MenuPeek::_valueString));
      else snprintf(out, size, "%d", *static_cast<int*>(variable));
      break;
    case GEM_VAL_BYTE:
      if (editing) copyText(out, size, menu.*(&MenuPeek::_valueString));
      else snprintf(out, size, "%u", static_cast<unsigned>(*static_cast<byte*>(variable)));
      break;
    case GEM_VAL_CHAR:
      copyText(out, size, editing ? menu.*(&MenuPeek::_valueString) : static_cast<const char*>(variable));
      break;
    default:
      break;
  }
}

size_t putText(uint8_t* out, const char* text, size_t size) {
  size_t length = 0;
  for (; length + 1 < size && text[length]; ++length) {
    const uint8_t c = static_cast<uint8_t>(text[length]);
    out[length] = c < 0x80 ? c : '?';
  }
  out[length] = 0;
  return length + 1;
}
}  // namespace

namespace MenuWhere {
void read(Report& report) {
  report = Report();
  if (screenSaverOn) report.flags |= kAsleep;
  if (flashSaveScreenVisible || displayNoticeVisible || presetSyncTransferScreenVisible
      || delegatedControlState.active) {
    report.flags |= kBusy;
  }
  VirtualListMenuWhere list;
  if (virtualListMenuWhere(list)) {
    report.flags |= kList;
    if (list.editing) report.flags |= kEditing;
    if (list.back) report.flags |= kBack;
    report.row = list.row;
    report.rows = list.rows;
    copyText(report.title, sizeof(report.title), list.title);
    copyText(report.label, sizeof(report.label), list.back ? "Back" : list.label);
    copyText(report.value, sizeof(report.value), list.value);
    return;
  }
  GEMPage* page = menu.getCurrentMenuPage();
  if (!page) {
    return;
  }
  copyText(report.title, sizeof(report.title), page->getTitle());
  report.row = page->getCurrentMenuItemIndex();
  report.rows = page->getItemsCount();
  GEMItem* item = page->getCurrentMenuItem();
  if (!item) {
    return;
  }
  const bool editing = menu.isEditMode();
  if (editing) report.flags |= kEditing;
  const char* prefix = "";
  const char* value = "";
  if (item->getType() == GEM_ITEM_BACK) {
    report.flags |= kBack;
    copyText(report.label, sizeof(report.label), "Back");
  } else if (menuLauncherRowText(item, prefix, value)) {
    // "Tuning:12 EDO" scrolls when it is long; report its two halves whole.
    size_t length = strlen(prefix);
    while (length && (prefix[length - 1] == ':' || prefix[length - 1] == '*')) --length;
    snprintf(report.label, sizeof(report.label), "%.*s", static_cast<int>(length), prefix);
    copyText(report.value, sizeof(report.value), value);
  } else {
    copyText(report.label, sizeof(report.label), item->getTitle());
    itemValue(*item, editing, report.value, sizeof(report.value));
  }
}

size_t encode(const Report& report, uint8_t* out) {
  size_t at = 0;
  out[at++] = report.flags & 0x7F;
  out[at++] = report.row & 0x7F;
  out[at++] = (report.row >> 7) & 0x7F;
  out[at++] = report.rows & 0x7F;
  out[at++] = (report.rows >> 7) & 0x7F;
  at += putText(out + at, report.title, sizeof(report.title));
  at += putText(out + at, report.label, sizeof(report.label));
  at += putText(out + at, report.value, sizeof(report.value));
  return at;
}
}  // namespace MenuWhere

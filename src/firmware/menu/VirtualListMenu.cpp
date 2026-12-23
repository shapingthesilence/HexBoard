#include "../FirmwareModule.h"
#include "CommandWheelOverlay.h"
#include "MenuAndDisplay.h"
#include "PlayedNotesOverlay.h"
#include "VirtualListMenu.h"
#include "../storage/PersistentDataModels.h"

namespace {
constexpr uint8_t VIRTUAL_LIST_ITEM_HEIGHT = 10;
constexpr uint8_t VIRTUAL_LIST_SCREEN_TOP_OFFSET = 18;
constexpr uint8_t VIRTUAL_LIST_VALUES_LEFT_OFFSET = 78;
constexpr uint8_t VIRTUAL_LIST_FONT_WIDTH = 6;
constexpr uint8_t VIRTUAL_LIST_FONT_HEIGHT = 8;
constexpr uint8_t VIRTUAL_LIST_SPRITE_WIDTH = 6;
constexpr uint8_t VIRTUAL_LIST_SPRITE_HEIGHT = 8;
constexpr uint8_t VIRTUAL_LIST_BACK_INDEX = 0;
constexpr uint8_t VIRTUAL_LIST_HEADER_DIVIDER_Y = VIRTUAL_LIST_SCREEN_TOP_OFFSET - 3;

static const unsigned char arrowLeftBits[] U8X8_PROGMEM = {
  0xc0, 0xc4, 0xc6, 0xc7, 0xc6, 0xc4, 0xc0, 0xc0
};

static const unsigned char arrowRightBits[] U8X8_PROGMEM = {
  0xc0, 0xc4, 0xcc, 0xdc, 0xcc, 0xc4, 0xc0, 0xc0
};

static const unsigned char currentDiamondBits[] U8X8_PROGMEM = {
  0xc0, 0xc4, 0xce, 0xdf, 0xce, 0xc4, 0xc0, 0xc0
};

}  // namespace

const unsigned char virtualListHeadphonesBits[] U8X8_PROGMEM = {
  0xc0, 0xde, 0xe1, 0xe1, 0xf3, 0xf3, 0xf3, 0xc0
};

const unsigned char virtualListTryingDiamondBits[] U8X8_PROGMEM = {
  0xc0, 0xc4, 0xca, 0xd1, 0xca, 0xc4, 0xc0, 0xc0
};

namespace {
VirtualListMenuProvider activeProvider;
bool active = false;
bool editing = false;
uint16_t currentItemIndex = VIRTUAL_LIST_BACK_INDEX;

uint16_t providerItemCount() {
  if (!activeProvider.getCount) {
    return 0;
  }
  return activeProvider.getCount(activeProvider.context);
}

uint16_t virtualItemCount() {
  uint16_t itemCount = providerItemCount();
  return static_cast<uint16_t>(1 + (itemCount > 0 ? itemCount : 1));
}

uint8_t menuItemsPerScreen() {
  return static_cast<uint8_t>((u8g2.getDisplayHeight() - VIRTUAL_LIST_SCREEN_TOP_OFFSET) / VIRTUAL_LIST_ITEM_HEIGHT);
}

uint8_t textInsetOffset() {
  return static_cast<uint8_t>((VIRTUAL_LIST_ITEM_HEIGHT - VIRTUAL_LIST_FONT_HEIGHT) / 2 - 1);
}

uint8_t spriteInsetOffset() {
  return static_cast<uint8_t>((VIRTUAL_LIST_ITEM_HEIGHT - VIRTUAL_LIST_FONT_HEIGHT) / 2
                              + (VIRTUAL_LIST_FONT_HEIGHT - VIRTUAL_LIST_SPRITE_HEIGHT) / 2);
}

uint8_t menuItemFullLength() {
  uint8_t titleLength = static_cast<uint8_t>((VIRTUAL_LIST_VALUES_LEFT_OFFSET - 5) / VIRTUAL_LIST_FONT_WIDTH);
  uint8_t valueLength = static_cast<uint8_t>((u8g2.getDisplayWidth() - VIRTUAL_LIST_VALUES_LEFT_OFFSET - 6) / VIRTUAL_LIST_FONT_WIDTH);
  return static_cast<uint8_t>(titleLength + valueLength);
}

void printMenuString(const char* text, uint8_t maxChars) {
  if (!text) {
    return;
  }
  for (uint8_t i = 0; i < maxChars && text[i] != '\0'; ++i) {
    u8g2.print(text[i]);
  }
}

void drawTitleBar() {
  drawCenteredMenuHeaderTitle(activeProvider.title);
  u8g2.drawHLine(0, VIRTUAL_LIST_HEADER_DIVIDER_Y, u8g2.getDisplayWidth());
}

void rowLabel(uint16_t itemIndex, char* output, size_t outputLength) {
  if (outputLength == 0) {
    return;
  }
  output[0] = '\0';
  uint16_t itemCount = providerItemCount();
  if (itemIndex == VIRTUAL_LIST_BACK_INDEX) {
    return;
  }
  if (itemCount == 0) {
    snprintf(output, outputLength, "%s", activeProvider.emptyLabel ? activeProvider.emptyLabel : "");
    return;
  }
  uint16_t providerIndex = static_cast<uint16_t>(itemIndex - 1);
  if (providerIndex >= itemCount || !activeProvider.getLabel) {
    return;
  }
  activeProvider.getLabel(activeProvider.context, providerIndex, output, outputLength);
}

VirtualListMenuRowType rowType(uint16_t itemIndex) {
  uint16_t itemCount = providerItemCount();
  if (itemIndex == VIRTUAL_LIST_BACK_INDEX || itemCount == 0 || !activeProvider.getRowType) {
    return VirtualListMenuRowType::Button;
  }
  uint16_t providerIndex = static_cast<uint16_t>(itemIndex - 1);
  if (providerIndex >= itemCount) {
    return VirtualListMenuRowType::Button;
  }
  return activeProvider.getRowType(activeProvider.context, providerIndex);
}

bool rowIsCurrent(uint16_t itemIndex) {
  uint16_t itemCount = providerItemCount();
  if (itemIndex == VIRTUAL_LIST_BACK_INDEX || itemCount == 0 || !activeProvider.isCurrent) {
    return false;
  }
  uint16_t providerIndex = static_cast<uint16_t>(itemIndex - 1);
  return providerIndex < itemCount
         && rowType(itemIndex) == VirtualListMenuRowType::Button
         && activeProvider.isCurrent(activeProvider.context, providerIndex);
}

// The marker beside a Button row: the diamond for the chosen item, or the
// provider's audition icon for the one being auditioned.
const unsigned char* rowMarker(uint16_t itemIndex) {
  if (rowIsCurrent(itemIndex)) {
    return currentDiamondBits;
  }
  uint16_t itemCount = providerItemCount();
  if (itemIndex == VIRTUAL_LIST_BACK_INDEX || itemCount == 0
      || !activeProvider.isAuditioning || !activeProvider.auditionIcon) {
    return nullptr;
  }
  uint16_t providerIndex = static_cast<uint16_t>(itemIndex - 1);
  return providerIndex < itemCount
         && rowType(itemIndex) == VirtualListMenuRowType::Button
         && activeProvider.isAuditioning(activeProvider.context, providerIndex)
    ? activeProvider.auditionIcon : nullptr;
}

uint16_t defaultSelectionIndex() {
  return virtualItemCount() > 1 ? 1 : VIRTUAL_LIST_BACK_INDEX;
}

uint16_t initialSelectionIndex() {
  uint16_t itemCount = providerItemCount();
  uint16_t providerIndex = 0;
  if (itemCount > 0
      && activeProvider.getInitialSelection
      && activeProvider.getInitialSelection(activeProvider.context, &providerIndex)
      && providerIndex < itemCount) {
    uint16_t itemIndex = static_cast<uint16_t>(providerIndex + 1);
    if (rowType(itemIndex) == VirtualListMenuRowType::Button) {
      return itemIndex;
    }
  }
  return defaultSelectionIndex();
}

void drawRows() {
  uint8_t perScreen = menuItemsPerScreen();
  uint16_t screenStart = static_cast<uint16_t>((currentItemIndex / perScreen) * perScreen);
  uint16_t totalItems = virtualItemCount();
  uint8_t y = VIRTUAL_LIST_SCREEN_TOP_OFFSET;
  char label[SYNTH_PRESET_MENU_LABEL_LENGTH] = {};

  for (uint8_t row = 0; row < perScreen; ++row) {
    uint16_t itemIndex = static_cast<uint16_t>(screenStart + row);
    if (itemIndex >= totalItems) {
      break;
    }
    uint8_t yText = static_cast<uint8_t>(y + textInsetOffset());
    uint8_t yDraw = static_cast<uint8_t>(y + spriteInsetOffset());

    if (itemIndex == VIRTUAL_LIST_BACK_INDEX) {
      u8g2.drawXBMP(5, yDraw, VIRTUAL_LIST_SPRITE_WIDTH, VIRTUAL_LIST_SPRITE_HEIGHT, arrowLeftBits);
    } else {
      rowLabel(itemIndex, label, sizeof(label));
      const unsigned char* marker = rowMarker(itemIndex);
      const unsigned char* icon = nullptr;
      if (providerItemCount() == 0) {
        u8g2.setCursor(5, yText);
      } else {
        VirtualListMenuRowType type = rowType(itemIndex);
        switch (type) {
          case VirtualListMenuRowType::Link:
            u8g2.setCursor(5, yText);
            u8g2.drawXBMP(u8g2.getDisplayWidth() - 8,
                          yDraw,
                          VIRTUAL_LIST_SPRITE_WIDTH,
                          VIRTUAL_LIST_SPRITE_HEIGHT,
                          arrowRightBits);
            break;
          case VirtualListMenuRowType::Checkbox:
          case VirtualListMenuRowType::Value:
          case VirtualListMenuRowType::Label:
            u8g2.setCursor(5, yText);
            break;
          case VirtualListMenuRowType::Button:
          default:
            icon = activeProvider.getIcon ? activeProvider.getIcon(activeProvider.context, itemIndex - 1) : nullptr;
            // Only a provider icon sits at the left; the chosen and audition
            // markers always sit at the right edge.
            u8g2.setCursor(icon ? 11 : 5, yText);
            if (icon) {
              u8g2.drawXBMP(5, yDraw, VIRTUAL_LIST_SPRITE_WIDTH, VIRTUAL_LIST_SPRITE_HEIGHT, icon);
            }
            if (marker) {
              u8g2.drawXBMP(u8g2.getDisplayWidth() - 8,
                            yDraw,
                            VIRTUAL_LIST_SPRITE_WIDTH,
                            VIRTUAL_LIST_SPRITE_HEIGHT,
                            marker);
            }
            break;
        }
      }
      const VirtualListMenuRowType type = providerItemCount() == 0 ? VirtualListMenuRowType::Button : rowType(itemIndex);
      const bool checkboxRow = type == VirtualListMenuRowType::Checkbox;
      const bool valueRow = checkboxRow || type == VirtualListMenuRowType::Value;
      // A Link or Label row may show a read-only value, such as the summary
      // beside a link to a settings page.
      char sideValue[16] = {};
      const bool sideValueRow = (type == VirtualListMenuRowType::Link || type == VirtualListMenuRowType::Label)
                                && activeProvider.getValue
                                && activeProvider.getValue(activeProvider.context, itemIndex - 1, sideValue, sizeof(sideValue));
      // Leave room for a right-edge marker. Rows without an icon start one
      // character further left, so the same length already ends short of it.
      const uint8_t labelLength = (valueRow || sideValueRow) ? (VIRTUAL_LIST_VALUES_LEFT_OFFSET-6)/VIRTUAL_LIST_FONT_WIDTH
                                           : static_cast<uint8_t>(menuItemFullLength() - (icon ? 1 : 0));
      printMenuString(label, labelLength);
      if (sideValueRow) {
        u8g2.setCursor(VIRTUAL_LIST_VALUES_LEFT_OFFSET, yText);
        printMenuString(sideValue, (u8g2.getDisplayWidth() - 8 - VIRTUAL_LIST_VALUES_LEFT_OFFSET) / VIRTUAL_LIST_FONT_WIDTH);
      }
      if (checkboxRow) {
        u8g2.drawFrame(VIRTUAL_LIST_VALUES_LEFT_OFFSET, yDraw, 7, 7);
        if (activeProvider.isChecked
            && activeProvider.isChecked(activeProvider.context, itemIndex - 1)) {
          u8g2.drawLine(VIRTUAL_LIST_VALUES_LEFT_OFFSET + 1, yDraw + 3,
                        VIRTUAL_LIST_VALUES_LEFT_OFFSET + 3, yDraw + 5);
          u8g2.drawLine(VIRTUAL_LIST_VALUES_LEFT_OFFSET + 3, yDraw + 5,
                        VIRTUAL_LIST_VALUES_LEFT_OFFSET + 5, yDraw + 1);
        }
      } else if(valueRow&&activeProvider.getValue){
        char value[16]={};activeProvider.getValue(activeProvider.context,itemIndex-1,value,sizeof(value));
        u8g2.setCursor(VIRTUAL_LIST_VALUES_LEFT_OFFSET,yText);
        printMenuString(value,(u8g2.getDisplayWidth()-VIRTUAL_LIST_VALUES_LEFT_OFFSET-4)/VIRTUAL_LIST_FONT_WIDTH);
      }
    }

    y = static_cast<uint8_t>(y + VIRTUAL_LIST_ITEM_HEIGHT);
  }
}

void drawPointer() {
  uint8_t perScreen = menuItemsPerScreen();
  uint8_t pointerRow = static_cast<uint8_t>(currentItemIndex % perScreen);
  uint8_t pointerY = static_cast<uint8_t>(pointerRow * VIRTUAL_LIST_ITEM_HEIGHT + VIRTUAL_LIST_SCREEN_TOP_OFFSET);
  u8g2.setDrawColor(2);
  const uint8_t x=editing?VIRTUAL_LIST_VALUES_LEFT_OFFSET-2:0;
  u8g2.drawBox(x, pointerY - 1, u8g2.getDisplayWidth() - 2-x, VIRTUAL_LIST_ITEM_HEIGHT + 1);
  u8g2.setDrawColor(1);
}

void drawScrollbar() {
  uint8_t perScreen = menuItemsPerScreen();
  uint16_t totalItems = virtualItemCount();
  uint16_t screensCount = static_cast<uint16_t>((totalItems + perScreen - 1) / perScreen);
  if (screensCount <= 1) {
    return;
  }
  uint16_t currentScreen = static_cast<uint16_t>(currentItemIndex / perScreen);
  uint16_t scrollbarHeight = static_cast<uint16_t>((u8g2.getDisplayHeight() - VIRTUAL_LIST_SCREEN_TOP_OFFSET + 1) / screensCount);
  if (scrollbarHeight == 0) {
    scrollbarHeight = 1;
  }
  uint16_t scrollbarPosition = static_cast<uint16_t>(currentScreen * scrollbarHeight + VIRTUAL_LIST_SCREEN_TOP_OFFSET - 1);
  uint8_t x = static_cast<uint8_t>(u8g2.getDisplayWidth() - 1);
  u8g2.drawLine(x,
                scrollbarPosition,
                x,
                static_cast<uint16_t>(scrollbarPosition + scrollbarHeight));
}

void handleBackRow() {
  if (activeProvider.back && activeProvider.back(activeProvider.context)) {
    return;
  }
  closeVirtualListMenu();
}

void selectCurrentItem() {
  uint16_t itemCount = providerItemCount();
  if (currentItemIndex == VIRTUAL_LIST_BACK_INDEX) {
    handleBackRow();
    return;
  }
  if (itemCount == 0) {
    redrawVirtualListMenu();
    return;
  }
  uint16_t providerIndex = static_cast<uint16_t>(currentItemIndex - 1);
  if(rowType(currentItemIndex)==VirtualListMenuRowType::Value&&activeProvider.adjust){editing=true;redrawVirtualListMenu();return;}
  if (providerIndex < itemCount && activeProvider.select) {
    activeProvider.select(activeProvider.context, providerIndex);
  }
}

}  // namespace

void openVirtualListMenu(const VirtualListMenuProvider& provider) {
  activeProvider = provider;
  active = true;
  editing = false;
  currentItemIndex = initialSelectionIndex();
  redrawVirtualListMenu();
}

bool virtualListMenuIsActive() {
  return active;
}

bool handleVirtualListMenuKey(byte keyCode) {
  if (!active) {
    return false;
  }

  if(editing){
    if(keyCode==GEM_KEY_UP||keyCode==GEM_KEY_DOWN){activeProvider.adjust(activeProvider.context,currentItemIndex-1,keyCode==GEM_KEY_UP?1:-1);}
    else if(keyCode==GEM_KEY_LEFT||keyCode==GEM_KEY_CANCEL||keyCode==GEM_KEY_OK){editing=false;}
    redrawVirtualListMenu();return true;
  }
  uint16_t totalItems = virtualItemCount();
  if (totalItems == 0) {
    return true;
  }

  switch (keyCode) {
    case GEM_KEY_UP:
      currentItemIndex = (currentItemIndex == 0)
                           ? static_cast<uint16_t>(totalItems - 1)
                           : static_cast<uint16_t>(currentItemIndex - 1);
      redrawVirtualListMenu();
      return true;
    case GEM_KEY_DOWN:
      currentItemIndex = (currentItemIndex + 1 >= totalItems)
                           ? 0
                           : static_cast<uint16_t>(currentItemIndex + 1);
      redrawVirtualListMenu();
      return true;
    case GEM_KEY_OK:
    case GEM_KEY_RIGHT:
      selectCurrentItem();
      return true;
    case GEM_KEY_LEFT:
    case GEM_KEY_CANCEL:
      handleBackRow();
      return true;
    default:
      return true;
  }
}

void redrawVirtualListMenu() {
  if (!active) {
    return;
  }
  dismissCommandWheelOverlay();
  uint16_t totalItems = virtualItemCount();
  if (totalItems > 0 && currentItemIndex >= totalItems) {
    currentItemIndex = static_cast<uint16_t>(totalItems - 1);
  }

  u8g2.firstPage();
  do {
    drawTitleBar();
    drawRows();
    drawPointer();
    drawScrollbar();
    drawPlayedNoteBadgeOnMenuFrame();
  } while (u8g2.nextPage());
}

void resetVirtualListMenuSelection() {
  if (!active) {
    return;
  }
  editing=false;currentItemIndex = initialSelectionIndex();
  redrawVirtualListMenu();
}

void closeVirtualListMenu() {
  if (!active) {
    return;
  }
  VirtualListMenuProvider provider = activeProvider;
  active = false;editing=false;
  currentItemIndex = VIRTUAL_LIST_BACK_INDEX;
  activeProvider = {};
  if (provider.close) {
    provider.close(provider.context);
  }
}

void deactivateVirtualListMenu() {
  active = false;editing=false;
  currentItemIndex = VIRTUAL_LIST_BACK_INDEX;
  activeProvider = {};
}

bool virtualListMenuHighlightedRow(uint16_t (*getCount)(void* context), uint16_t& providerIndex) {
  providerIndex = VIRTUAL_LIST_MENU_NO_ROW;
  if (!active || !getCount || activeProvider.getCount != getCount) {
    return false;
  }
  if (currentItemIndex != VIRTUAL_LIST_BACK_INDEX && currentItemIndex - 1u < providerItemCount()) {
    providerIndex = static_cast<uint16_t>(currentItemIndex - 1);
  }
  return true;
}

bool virtualListMenuWhere(VirtualListMenuWhere& where) {
  where = VirtualListMenuWhere();
  if (!active) {
    return false;
  }
  where.title = activeProvider.title ? activeProvider.title : "";
  where.row = currentItemIndex;
  where.rows = virtualItemCount();
  where.back = currentItemIndex == VIRTUAL_LIST_BACK_INDEX;
  where.editing = editing;
  if (where.back) {
    return true;
  }
  rowLabel(currentItemIndex, where.label, sizeof(where.label));
  if (providerItemCount() == 0) {
    return true;
  }
  const uint16_t providerIndex = static_cast<uint16_t>(currentItemIndex - 1);
  if (rowType(currentItemIndex) == VirtualListMenuRowType::Checkbox) {
    const bool checked = activeProvider.isChecked && activeProvider.isChecked(activeProvider.context, providerIndex);
    snprintf(where.value, sizeof(where.value), "%s", checked ? "On" : "Off");
  } else if (activeProvider.getValue) {
    activeProvider.getValue(activeProvider.context, providerIndex, where.value, sizeof(where.value));
  }
  return true;
}

# Builds the HexBoard firmware. Common commands:
#
#   make setup      install the board support and libraries this firmware needs
#   make            build build/HexBoard_Update.uf2 and build/HexBoard_Factory.uf2
#   make install    build, then update the connected HexBoard, keeping its sounds
#   make check      run the tests that need no board
#   make manual     check the manual against the firmware's menus
#
# The Arduino IDE cannot build this sketch: the steps below also build the apps
# and arrange the memory the synth, sampler and apps share.

FQBN = rp2040:rp2040:generic:flash=16777216_8388608,freq=250,opt=Small,os=none,profile=Disabled,rtti=Disabled,stackprotect=Disabled,exceptions=Disabled,dbgport=Disabled,dbglvl=None,usbstack=picosdk,ipbtstack=ipv4only,uploadmethod=default
PWM_BITS ?= 10
HEXBOARD_ENABLE_SEQUENCER ?= 0
HEXBOARD_ENABLE_SAMPLER ?= 1
# Apps to build in, in menu order. scripts/test_apps.py also needs the ones in
# apps/tests, which never ship.
APPS ?= apps/echo
USB_MANUFACTURER ?= \"HexBoard\"
USB_PRODUCT ?= \"HexBoard\"
BUILD_DIR ?= build
# The versions this firmware is tested with; make setup installs them.
CORE_VERSION = 6.2.0
CORE_INDEX = https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json
LIBRARIES = "GEM@1.8.1" "U8g2@2.36.19" "Adafruit GFX Library@1.12.6"
# arduino-cli insists that the sketch's folder is called HexBoard. In a folder
# with another name, it compiles through a link that has the right one.
ifeq ($(notdir $(CURDIR)),HexBoard)
SKETCH_DIR = .
else
SKETCH_LINK_DIR := $(or $(TMPDIR),/tmp)/hexboard-sketch-$(firstword $(shell printf '%s' "$(CURDIR)" | cksum))
SKETCH_DIR = $(SKETCH_LINK_DIR)/HexBoard
endif
OUTPUT_DIR = $(if $(filter /%,$(BUILD_DIR)),$(BUILD_DIR),$(CURDIR)/$(BUILD_DIR))
# Single-line 03h flash reads must stay within the chips' 50 MHz Read Data
# limit: 250 MHz / 6 = 41.7 MHz. Quad modes hang Classic units with JW flash.
BOOT2_SOURCE = boot2/boot2_generic_03h_6_padded_checksum.S
ARDUINO_BIN = $(BUILD_DIR)/HexBoard.ino.bin
ARDUINO_UF2 = $(BUILD_DIR)/HexBoard.ino.uf2
FACTORY_LIBRARY_DIR = factory-library
FACTORY_FILESYSTEM_DIR = $(BUILD_DIR)/factory-filesystem
FACTORY_FILESYSTEM_IMAGE = $(BUILD_DIR)/factory.littlefs.bin
FACTORY_LIBRARY_BUILDER = scripts/build_factory_library.py
FACTORY_UF2_BUILDER = scripts/build_factory_uf2.py
# Keeps the division, 64-bit multiply and memory helpers used by the audio
# renderer in RAM; flash reads there cause audible dropouts.
RAM_HELPERS_SCRIPT = scripts/place_audio_helpers_in_ram.py
# Reserves the fixed-address RAM shared by the sound engines and apps.
ENGINE_REGION_SCRIPT = scripts/place_engine_region.py
# Fails the build if anything unreviewed uses the loadable wavetable engine.
ENGINE_IMAGE_CHECK = scripts/check_engine_image.py
# Compiles the apps and embeds them in the firmware.
APP_BUILDER = scripts/build_app.py
PYTHON ?= python3
ifeq ($(HEXBOARD_ENABLE_SEQUENCER),1)
FACTORY_UF2 = $(BUILD_DIR)/HexBoard_Sequencer_Factory.uf2
UPDATE_UF2 = $(BUILD_DIR)/HexBoard_Sequencer_Update.uf2
else
FACTORY_UF2 = $(BUILD_DIR)/HexBoard_Factory.uf2
UPDATE_UF2 = $(BUILD_DIR)/HexBoard_Update.uf2
endif
BUILD_PROPERTIES = --build-property 'compiler.cpp.extra_flags=-DPWM_BITS=$(PWM_BITS) -DHEXBOARD_ENABLE_SEQUENCER=$(HEXBOARD_ENABLE_SEQUENCER) -DHEXBOARD_ENABLE_SAMPLER=$(HEXBOARD_ENABLE_SAMPLER) "-I{build.path}/apps" "-I{build.source.path}/core"' \
	--build-property 'recipe.hooks.prebuild.1.pattern="$(PYTHON)" "{build.source.path}/$(APP_BUILDER)" --compiler "{compiler.path}{compiler.cpp.cmd}" --output "{build.path}/apps" --embed $(APPS)' \
	--build-property 'compiler.c.elf.extra_flags=-Wl,--emit-relocs' \
	--build-property build.usb_manufacturer="$(USB_MANUFACTURER)" \
	--build-property build.usb_product="$(USB_PRODUCT)" \
	--build-property 'recipe.hooks.linking.prelink.2.pattern="{compiler.path}{compiler.S.cmd}" {compiler.c.elf.flags} {compiler.c.elf.extra_flags} -c "{build.source.path}/$(BOOT2_SOURCE)" -o "{build.path}/boot2.o"' \
	--build-property 'recipe.hooks.linking.prelink.3.pattern="$(PYTHON)" "{build.source.path}/$(RAM_HELPERS_SCRIPT)" "{build.path}/memmap_default.ld"' \
	--build-property 'recipe.hooks.linking.prelink.4.pattern="$(PYTHON)" "{build.source.path}/$(ENGINE_REGION_SCRIPT)" "{build.path}/memmap_default.ld"'

FACTORY_LIBRARY_SOURCES_RAW := $(shell find $(FACTORY_LIBRARY_DIR) -type f | sed 's/ /__HEXBOARD_SPACE__/g')
FACTORY_LIBRARY_SOURCES := $(subst __HEXBOARD_SPACE__,\ ,$(FACTORY_LIBRARY_SOURCES_RAW))
FIRMWARE_SOURCES := HexBoard.ino $(BOOT2_SOURCE) $(shell find src/firmware core -type f) $(FACTORY_LIBRARY_BUILDER) $(FACTORY_UF2_BUILDER) $(RAM_HELPERS_SCRIPT) $(ENGINE_REGION_SCRIPT) $(ENGINE_IMAGE_CHECK) $(APP_BUILDER) scripts/app.ld $(shell find apps -type f) $(FACTORY_LIBRARY_SOURCES)

.PHONY: all setup check firmware sequencer-disabled sequencer-enabled sequencer-builds install manual manual-export

all: firmware

setup:
	arduino-cli core install rp2040:rp2040@$(CORE_VERSION) --additional-urls $(CORE_INDEX)
	arduino-cli lib install $(LIBRARIES)
	$(PYTHON) scripts/fix_gem_return.py

check:
	$(PYTHON) scripts/test_host.py

firmware: $(FIRMWARE_SOURCES) Makefile | $(BUILD_DIR)
	$(PYTHON) $(FACTORY_LIBRARY_BUILDER) --library "$(FACTORY_LIBRARY_DIR)" --output "$(FACTORY_FILESYSTEM_DIR)"
	$(if $(SKETCH_LINK_DIR),mkdir -p "$(SKETCH_LINK_DIR)" && ln -sfn "$(CURDIR)" "$(SKETCH_DIR)")
	cd "$(SKETCH_DIR)" && arduino-cli compile -b $(FQBN) $(BUILD_PROPERTIES) --output-dir "$(OUTPUT_DIR)" .
	$(PYTHON) $(FACTORY_UF2_BUILDER) \
		--firmware-binary "$(ARDUINO_BIN)" \
		--firmware "$(ARDUINO_UF2)" \
		--filesystem-dir "$(FACTORY_FILESYSTEM_DIR)" \
		--filesystem-image "$(FACTORY_FILESYSTEM_IMAGE)" \
		--factory-output "$(FACTORY_UF2)" \
		--update-output "$(UPDATE_UF2)"
	$(PYTHON) $(ENGINE_IMAGE_CHECK) "$(BUILD_DIR)/HexBoard.ino.elf" --uf2 "$(UPDATE_UF2)" \
		|| { rm -f "$(ARDUINO_UF2)" "$(FACTORY_UF2)" "$(UPDATE_UF2)"; exit 1; }

$(BUILD_DIR):
	mkdir -p $(BUILD_DIR)

# The manual Sync shows: lessons and reference checked on the firmware itself,
# running against a simulated board (tools/manual). manual-export also builds
# that simulator for the browser and writes Sync's copy.
manual:
	$(PYTHON) tools/manual/build_manual.py

manual-export:
	$(PYTHON) tools/manual/build_manual.py --export

sequencer-disabled:
	"$(MAKE)" HEXBOARD_ENABLE_SEQUENCER=0 BUILD_DIR=build firmware

sequencer-enabled:
	"$(MAKE)" HEXBOARD_ENABLE_SEQUENCER=1 BUILD_DIR=build firmware

sequencer-builds:
	"$(MAKE)" sequencer-enabled
	"$(MAKE)" sequencer-disabled

# Firmware only: sounds, tunings and settings on the board are kept.
install: firmware
	$(PYTHON) scripts/install_firmware.py "$(UPDATE_UF2)"

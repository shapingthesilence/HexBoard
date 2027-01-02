/* Links an app for the engine region; see src/firmware/engine/AppInterface.h.
 * One contiguous image: header, code, constants, initialized data. The firmware
 * copies it to the base and zeroes __hb_zero_start to __hb_zero_end. */
MEMORY { REGION (rwx) : ORIGIN = 0x20000100, LENGTH = 81920 } /* kPcmBytes, the region's guaranteed size */

SECTIONS {
  .image : {
    KEEP(*(.hb_app_header))
    __hb_header_end = .;
    *(.text .text.* .time_critical .time_critical.*)
    *(.rodata .rodata.*)
    . = ALIGN(4);
    *(.data .data.*)
    . = ALIGN(8);
    __hb_image_end = .;
  } > REGION
  .zero (NOLOAD) : {
    *(.bss .bss.* COMMON .noinit .noinit.*)
    . = ALIGN(8);
    __hb_zero_end = .;
  } > REGION
  .constructors : { KEEP(*(.init_array .init_array.* .ctors .ctors.*)) }
  ASSERT(SIZEOF(.constructors) == 0, "Apps cannot use global constructors; set values up in start()")
  /DISCARD/ : { *(.ARM.exidx* .ARM.extab* .comment .ARM.attributes .note*) }
}

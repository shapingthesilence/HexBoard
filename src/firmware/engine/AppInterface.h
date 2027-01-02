#ifndef HEXBOARD_APP_INTERFACE_H
#define HEXBOARD_APP_INTERFACE_H

/* The contract between HexBoard firmware and an app. Plain C with no firmware
 * includes: apps are compiled and linked on their own, and reach the firmware
 * only through the HbHost table that start() receives.
 *
 * An app uses the engine region, a fixed block of RAM that otherwise holds the
 * wavetable engine or the sampler. There are two types.
 *
 * A full-screen app has the whole HexBoard. While it runs, the synth, sequencer,
 * menus and saving are stopped. Holding the encoder for 1.5 seconds always leaves
 * it. If it stops responding, the HexBoard restarts.
 *
 * A synth app is an instrument: it makes the sound of each note and the HexBoard
 * stays as it is. Layouts, tunings, lights, MIDI, the arpeggiator, glide, pitch
 * bend, vibrato, the amp envelope, drive and volume all work on it. Its settings
 * have a page in the Synth menu and are saved with the sound. Its header has a
 * `synth`, and only `start` of the functions below it.
 *
 * Compatibility: append new host functions and raise the minor version. Changing
 * or reordering anything raises the major version. While the major version is 0,
 * the minor version must match exactly too. The header fields up to app_version
 * never move, so any board can name and remove any app.
 *
 * Limits: code, data and zeroed data take at most 81,920 bytes together. start,
 * tick, event and stop run on Core 0's 4 KiB stack, which has no guard: keep all
 * their locals below about 2 KB and put buffers in `memory`. No single
 * function may have more than 1,024 bytes, or in a synth app 256, and 512 in start.
 *
 * float and <math.h> work, but each operation takes a hundred cycles or more. Use
 * them in start, for a table of sines say, and whole numbers in anything that makes
 * sound. */

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define HB_APP_MAGIC 0x50414248u /* "HBAP" */
#define HB_APP_ABI_MAJOR 0
#define HB_APP_ABI_MINOR 3
#define HB_APP_BASE 0x20000100u
#define HB_KEY_COUNT 140
#define HB_SYNTH_VOICES 8
#define HB_SYNTH_PARAMETERS 16 /* at most */

/* Event types. */
#define HB_EVENT_KEY_DOWN 1    /* key: 0-139 */
#define HB_EVENT_KEY_UP 2
#define HB_EVENT_TURN 3        /* value: +1 per encoder step that moves down a menu, clockwise
                                * unless the user reversed the knob, or -1 */
#define HB_EVENT_BUTTON_DOWN 4 /* encoder button */
#define HB_EVENT_BUTTON_UP 5   /* a click: not sent after the hold that leaves the app */
/* A MIDI message to the HexBoard, as status | data1 << 8 | data2 << 16. Channel
 * messages, and the clock's 0xF8, 0xFA, 0xFB and 0xFC; SysEx stays with the firmware.
 * A note-on with velocity 0 is a note-off. */
#define HB_EVENT_MIDI 6

typedef struct HbEvent {
  uint16_t size;
  uint8_t type;
  uint8_t key;
  int32_t value;
  uint32_t time_us;
} HbEvent;

/* Everything here stays valid until stop() returns. Call the functions from
 * Core 0 (start, tick, event, stop) unless marked "either core".
 * A synth app has sample_rate, seed, memory, memory_bytes, time_us, log (only in
 * start) and parameters. Everything else is 0 for it. */
typedef struct HbHost {
  uint16_t size;
  uint16_t abi_major, abi_minor;
  uint8_t hardware_version; /* 11 for V1.1, 12 for V1.2 */
  uint8_t key_count;
  uint16_t screen_width, screen_height;
  uint32_t sample_rate; /* audio_block samples per second */
  uint32_t seed;        /* different on every start */
  void *memory;         /* zeroed RAM after the app, aligned to 8 bytes */
  uint32_t memory_bytes;

  uint32_t (*time_us)(void);        /* either core */
  uint32_t (*stop_requested)(void); /* either core: core1_run must return soon */
  void (*exit)(void);               /* leave the app after this call returns */
  void (*log)(const char *text);    /* one line on the USB serial port */

  /* Lights: hue 0-359, saturation and brightness 0-255. The lights change
   * together after the current tick or event, at the user's brightness. */
  void (*set_light)(uint32_t key, uint32_t hue, uint32_t saturation, uint32_t brightness);
  /* Hexagonal position: row 0 at the top to 13, column 0 at the left to 19. A key's
   * six neighbors are two columns away in its row, and one column away in the rows
   * above and below. Returns 1, or 0 for the seven command buttons at the left, keys
   * 0, 20, 40 to 120, whose position is set too. */
  uint32_t (*key_position)(uint32_t key, int32_t *column, int32_t *row);

  /* Screen: draw a whole picture, then show it. It is 128 by 128 pixels, from 0, 0
   * at the top left. Text is plain ASCII, 6 pixels wide per character, or 10 when
   * large. y is its baseline: capitals rise 9 pixels above it, or 13. */
  void (*screen_clear)(void);
  void (*screen_text)(int32_t x, int32_t y, const char *text, uint32_t large);
  void (*screen_box)(int32_t x, int32_t y, int32_t width, int32_t height, uint32_t lit);
  void (*screen_show)(void);

  /* A complete channel message of 2 or 3 bytes, to the user's MIDI outputs.
   * When the app ends, All Notes Off goes to every channel it played on. */
  void (*midi_send)(const uint8_t *message, uint32_t length);

  /* The pitch of a key in the user's tuning, layout and transposition, in
   * thousandths of a hertz: 440000 is A4. It stays the same while the app runs.
   * 0 for the command buttons and for keys without a pitch. */
  uint32_t (*key_pitch)(uint32_t key);

  /* A synth app's settings, one byte each in the order of HbSynth's parameters.
   * They can change at any time: read them in note_on or render. */
  const volatile uint8_t *parameters;
} HbHost;

/* One setting of a synth app. Sounds save the number, so never change what a
 * number means or the order of the settings: add new ones at the end. */
typedef struct HbParameter {
  char name[12];    /* 1 to 11 characters */
  uint8_t maximum;  /* 1 to 100; the setting goes from 0 to this */
  uint8_t initial;
  uint16_t reserved; /* 0 */
  /* 0 shows the number. Otherwise a name of 1 to 7 characters for each of the
   * maximum + 1 settings. */
  const char *const *choices;
} HbParameter;

/* What makes an app a synth app. The HexBoard calls these for each voice, never
 * two at a time, normally on Core 1. They run from RAM while flash may be busy:
 * they may not allocate memory, lock, mask interrupts, or use DMA or anything in
 * flash. All voices together have about 1,100 microseconds for 64 samples. */
typedef struct HbSynth {
  uint32_t parameter_count;
  const HbParameter *parameters;
  /* A new note, velocity 1 to 127. Set up everything about this voice: its last
   * note may have ended without notice. The HexBoard makes soft notes softer, so
   * use velocity for tone. Pitch is how far one sample is through a cycle, where
   * 2^32 is a whole cycle: add it to a uint32_t phase, or divide 2^32 by it for
   * the length of a cycle in samples. It is never 0 and always below 2^31. A voice
   * that is taken from a sounding note has been faded out first. When a key only
   * moves the pitch, as in mono legato, there is no note_on. */
  void (*note_on)(uint32_t voice, uint32_t pitch, uint32_t velocity);
  /* The voice's next `frames` samples, at most 64, at full level: the HexBoard
   * applies the envelope and mixes the voices. The pitch follows bends, glides and
   * vibrato. Return 0 when the note has died away, else 1: the HexBoard fades out
   * the block that came with the 0. */
  uint32_t (*render)(uint32_t voice, uint32_t pitch, int16_t *samples, uint32_t frames);
} HbSynth;

/* At the start of every app image, at HB_APP_BASE. scripts/build_app.py fills
 * in the sizes and checksums. */
typedef struct HbAppHeader {
  uint32_t magic;
  uint16_t abi_major, abi_minor;
  uint32_t header_bytes;
  uint32_t image_bytes; /* this header, code and initialized data */
  uint32_t zero_bytes;  /* zeroed data that follows the image */
  uint32_t base;
  uint32_t image_crc;   /* CRC-32 of the image after this header */
  uint32_t header_crc;  /* CRC-32 of this header with header_crc as 0 */
  uint8_t object_id[16];
  char name[32];
  uint32_t app_version;

  int32_t (*start)(const HbHost *host); /* 0 when ready to run */
  /* Full-screen apps only, from here to core1_run. */
  void (*tick)(uint32_t now_us);        /* required; repeatedly; return within milliseconds */
  void (*event)(const HbEvent *event);  /* optional */
  void (*stop)(void);                   /* optional; Core 1 has already left */
  /* At most one of these. audio_block makes the sound: it writes `frames` mono
   * samples in the time they take to play, normally on Core 1. core1_run has
   * Core 1 to itself, without sound, until it returns. Neither may allocate
   * memory, lock, mask interrupts or call anything in flash. */
  void (*audio_block)(int16_t *samples, uint32_t frames);
  void (*core1_run)(void);
  const HbSynth *synth; /* synth apps only */
  uint32_t reserved[7]; /* 0 */
} HbAppHeader;

/* Every app defines one, naming what it uses in the order above, and leaves the rest out:
 * HB_APP(myApp) = { HB_APP_INTERFACE, .object_id = { ... }, .name = "My App", ... }; */
#define HB_APP_INTERFACE \
  .magic = HB_APP_MAGIC, .abi_major = HB_APP_ABI_MAJOR, .abi_minor = HB_APP_ABI_MINOR, \
  .header_bytes = sizeof(HbAppHeader), .base = HB_APP_BASE
#ifdef __arm__
#define HB_APP(variable) \
  extern const HbAppHeader variable; \
  __attribute__((section(".hb_app_header"), used)) const HbAppHeader variable
#else /* compiled for a test on a computer */
#define HB_APP(variable) \
  extern const HbAppHeader variable; \
  const HbAppHeader variable
#endif

#ifdef __cplusplus
}
#endif
#endif

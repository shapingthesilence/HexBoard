#pragma once
#include <cstdint>
#include "structs/sio.h"
#include "timer.h"
// Audio and LED data move by DMA on the board. Nothing moves here.
struct dma_channel_config { uint32_t ctrl = 0; };
struct SimulatedDma { uint32_t ints0 = 0, ints1 = 0, inte0 = 0, inte1 = 0; };
extern SimulatedDma simulatedDma;
#define dma_hw (&simulatedDma)
struct SimulatedPwm { struct Slice { uint32_t csr, div, ctr, cc, top; } slice[8]; };
extern SimulatedPwm simulatedPwm;
#define pwm_hw (&simulatedPwm)
constexpr unsigned DMA_SIZE_8 = 0, DMA_SIZE_16 = 1, DMA_SIZE_32 = 2, DMA_IRQ_0 = 11, DMA_IRQ_1 = 12, PWM_CHAN_A = 0, PWM_CHAN_B = 1;
inline int dma_claim_unused_channel(bool) { return 0; }
inline void dma_channel_unclaim(unsigned) {}
inline dma_channel_config dma_channel_get_default_config(unsigned) { return {}; }
inline void channel_config_set_transfer_data_size(dma_channel_config*, unsigned) {}
inline void channel_config_set_read_increment(dma_channel_config*, bool) {}
inline void channel_config_set_write_increment(dma_channel_config*, bool) {}
inline void channel_config_set_dreq(dma_channel_config*, unsigned) {}
inline void channel_config_set_chain_to(dma_channel_config*, unsigned) {}
inline void channel_config_set_high_priority(dma_channel_config*, bool) {}
inline void dma_channel_configure(unsigned, const dma_channel_config*, volatile void*, const volatile void*, uint32_t, bool) {}
inline void dma_channel_set_read_addr(unsigned, const volatile void*, bool) {}
inline void dma_channel_set_write_addr(unsigned, volatile void*, bool) {}
inline void dma_channel_set_trans_count(unsigned, uint32_t, bool) {}
inline void dma_channel_set_irq0_enabled(unsigned, bool) {}
inline void dma_channel_set_irq1_enabled(unsigned, bool) {}
inline void dma_channel_abort(unsigned) {}
inline bool dma_channel_is_busy(unsigned) { return false; }
inline void dma_start_channel_mask(uint32_t) {}

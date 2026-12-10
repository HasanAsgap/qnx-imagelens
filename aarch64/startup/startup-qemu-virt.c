/*
 * startup-qemu-virt — minimal board startup for QEMU 'virt' (aarch64).
 *
 * ImageLens Gate 2 (QNX Global Hackathon 2026). Written from scratch against
 * QNX SDP 8.0 libstartup.a because the SDP baseline install on this machine
 * does not ship the official startup-qemu-virt binary (package
 * com.qnx.qnx800.target.qemuvirt, needs myQNX login to install).
 *
 * Method: framework function prototypes + signatures were recovered by
 * disassembling libstartup.a (see hidden_files/GATE2-AARCH64-20261210.md §5).
 * No BSP source was used. The board only provides board_init() (empty — the
 * lib default is already a no-op, we do not override it) and main().
 *
 * Framework flow (from _main.o disassembly):
 *   _start -> _main -> board_init() -> cpu_startup() -> ws_alloc/syspage
 *          -> main(argc, argv, envp) -> write_syspage_memory() -> startnext
 *          (hands control to procnto).
 *
 * This file is linked as a RELOCATABLE object (ld -r), exactly like the
 * official startup-x86 in the SDP (which is Type REL, no program headers).
 * mkifs relocates it to the [image=] address and uses _start as entry.
 *
 * QEMU virt memory map used here (all from the DTB when available, with
 * QEMU defaults as fallback):
 *   RAM     0x40000000, size from -m (DTB /memory node)
 *   UART0   0x90000000 PL011 (DTB pl011 node; IRQ 33)
 *   GICD    0x08000000 GICv2 distributor (DTB intc node)
 *   GICC    0x08010000 GICv2 CPU interface
 *   Generic timer: ARM architected (CNTFRQ/CNTVCT), PPI 27/28
 */

#include <stdint.h>
#include <stddef.h>

/* ------------------------------------------------------------------ */
/* Framework functions (libstartup.a) — prototypes recovered by       */
/* disassembly. All are void(void) except where noted.                 */
/* ------------------------------------------------------------------ */
extern void init_system_private(void);          /* parses cmdline, syspage */
extern void fdt_init(uint64_t paddr);           /* fdt_init(dtb phys addr) */
extern void init_raminfo_fdt(void);             /* RAM from DTB (global fdt) */
extern void gic_v2_init(uint64_t gicd, uint64_t gicc);
extern void init_qtime_v8gt(unsigned timer0, unsigned timer1);
extern void init_cpuinfo(void);
extern void init_cacheattr(void);               /* no-op on aarch64 */
extern void init_mmu(void);
extern uint64_t elf_map(uint64_t vaddr, uint64_t paddr, uint64_t size,
                        uint32_t p_flags);
extern uint64_t aarch64_map(uint64_t vaddr, uint64_t paddr, uint64_t size,
                            uint32_t page_flags);
/* aarch64_map is a wrapper that no-ops when its "mapping active" flag
 * (read via a pointer that is NULL on a shim boot) is clear. The real
 * mapper is the static aarch64_map.part.0, 0x4f0 bytes before
 * aarch64_map in the same object file (fixed relative offset). Call
 * it directly to map RAM / kernel VAs. Signature:
 *   map_part0(vaddr, paddr, size, page_flags) -> vaddr.
 * page_flags: R=0x100, W=0x200, X=0x400 (0x700 = RWX, as init_mmu
 * uses for the IFS region). */
static uint64_t map_part0(uint64_t vaddr, uint64_t paddr, uint64_t size,
                          uint32_t flags)
{
    typedef uint64_t (*map_fn_t)(uint64_t, uint64_t, uint64_t, uint32_t);
    map_fn_t fn = (map_fn_t)((uintptr_t)aarch64_map - 0x4f0);
    return fn(vaddr, paddr, size, flags);
}
extern void init_hwinfo(void);                  /* no-op on aarch64 */
extern void add_ram(uint64_t start, uint64_t size);

/* --- Kernel debug callout (PL011) — Gate 2 FIX 4, 10 Des 2026 -------- */
/* Disassembly proof (libstartup.a, /tmp/startup-probe/):                */
/* - The kernel's kprintf/display_msg output goes through the syspage   */
/*   callout section: struct callout_entry.debug[0] = {display_char,   */
/*   poll_key, break_detect} (sys/syspage.h). Until a debug callout is  */
/*   registered, the kernel boots silently — display_msg in the boot    */
/*   script prints nothing and there is no way to see where the boot    */
/*   script stalls. That is exactly the current block.                  */
/* - set_debug(idx, table, name_suffix) (common_options.o) does the    */
/*   whole job: it calls table->init(idx, suffix, table[idx*8+8]),      */
/*   installs table->put via set_print_char (idx==0), and registers    */
/*   the three callout code blocks via add_callout(type, start) with   */
/*   type = idx*32 + 8 + i*8 (idx=0 -> 8/16/24 = debug[0] offsets in   */
/*   struct callout_entry). alloc_syspage_memory() then runs           */
/*   output_callouts() twice: it copies [start, start+size) into the   */
/*   syspage callout section and patches the 0xabcd placeholder with   */
/*   the UART VA via patch_debug -> callout_io_map -> aarch64_map      */
/*   (works: shdr is set, 0x40200fa0, flags1 0x21 bit 0 set, gdb-verified). */
/* - struct debug_device is 0x40 bytes (recovered from set_debug +     */
/*   select_one disassembly): +0 name, +8 data string (idx 0), +16     */
/*   data string (idx 1), +24 init fn, +32 put fn, +40 display_char,   */
/*   +48 poll_key, +56 break_detect. The data string is parsed by      */
/*   init_pl011's parse_line (strtopaddr) into dbg_device[idx] = the   */
/*   UART physical address; init_pl011 then programs IBRD/FBRD/LCRH   */
/*   and CR=0x301. The callout code blocks are descriptors: +0 ?, +8   */
/*   patch fn (filled by the linker with patch_debug), +16 code size,  */
/*   +20 code (start_xxx / end_xxx symbols bracket it).                     */
/* - Must be called EARLY in main(), before the syspage finalisation   */
/*   block at the end of main() (which runs alloc_syspage_memory).      */
extern void set_debug(int idx, const void *table, const char *name_suffix);
extern void init_pl011(int idx, const char *suffix, const char *data);
extern void put_pl011(int ch);
extern void display_char_pl011(void);
extern void poll_key_pl011(void);
extern void break_detect_pl011(void);

static const void *debug_devices_pl011[] = {
    /* entry 0: name, data0, data1, init, put, display, poll, break */
    (const void *)"pl011",              /* +0  name */
    (const void *)"0x9000000",          /* +8  UART0 paddr (idx 0) */
    (const void *)0,                    /* +16 (idx 1, unused) */
    (const void *)init_pl011,           /* +24 */
    (const void *)put_pl011,            /* +32 */
    (const void *)display_char_pl011,   /* +40 */
    (const void *)poll_key_pl011,       /* +48 */
    (const void *)break_detect_pl011,   /* +56 */
};

/* --- Syspage finalisation (Gate 2 fix, 10 Des 2026) ----------------- */
/* Disassembly proof (libstartup.a, /tmp/startup-probe/):               */
/* - alloc_syspage_memory() is called ONLY from init_system_private(),  */
/*   which no board main() in this shim boot ever calls — so the final  */
/*   syspage was never allocated and system_private.kern_syspageptr     */
/*   (offset 56, the value cpu_startnext passes to the kernel in x0)   */
/*   stayed as uninitialised ws-buffer garbage (x0=0x300000000303038). */
/* - cpu_alloc_syspage_memory() needs calloc_ram (RAM registered via    */
/*   add_ram — done) + aarch64_map (page tables live after init_mmu —   */
/*   done) + the mem section (add_sysram, walks the asinfo RAM list).   */
/* - The system_private section (96 B) is normally allocated by        */
/*   init_system_private's first set_syspage_section(lsp+0x10, 96).    */
/* - avoid_ram() protects the startup+IFS image from calloc_ram, which */
/*   would otherwise be free to allocate over the unmarked IFS.         */
/* lsp is the framework's syspage pointer variable; &lsp is the base   */
/* of its section-pointer table (section[0] slot at &lsp+0x10).        */
extern void *lsp;
extern void *_syspage_ptr;
extern void set_syspage_section(void *slot, unsigned size);
extern uint64_t calloc_ram(uint64_t size, uint64_t align);
extern void add_sysram(void);
extern void alloc_syspage_memory(void);
extern void avoid_ram(uint64_t start, uint64_t size);

/* Forward declaration (PL011 output is defined below). */
static void pl011_puts(const char *s);

/* ------------------------------------------------------------------ */
/* Stack protector support. libstartup.a was compiled with            */
/* -fstack-protector, so it references these; the board provides them */
/* (the official BSPs do the same). The guard value is a fixed        */
/* non-zero constant — adequate for a boot-time startup.               */
/* ------------------------------------------------------------------ */
uintptr_t __stack_chk_guard = 0x5a5a5a5a5a5a5a5aULL;

void __stack_chk_fail(void)
{
    pl011_puts("imagelens-startup: STACK CHECK FAILED\n");
    for (;;)
        ;
}

/*
 * init_asinfo() — board-provided (called by the framework's add_ram after
 * as_add). It populates the "asinfo" (address-space info) section of the
 * system page with the board's memory-mapped device regions. A minimal
 * board needs none: RAM is already registered by as_add, and drivers
 * mmap device memory by physical address. Empty is the safe fallback.
 */
void init_asinfo(int dummy)
{
    (void)dummy;
}

/* ------------------------------------------------------------------ */
/* QEMU virt defaults (used only if the DTB cannot be parsed).          */
/* ------------------------------------------------------------------ */
#define QEMU_RAM_BASE   0x40000000ULL
#define QEMU_RAM_SIZE   0x10000000ULL   /* 256 MB (-m 256) */
#define QEMU_IMAGE_BASE 0x40200000ULL   /* [image=...] in minimal.build */
#define QEMU_UART0_BASE 0x09000000ULL
#define QEMU_GICD_BASE  0x08000000ULL
#define QEMU_GICC_BASE  0x08010000ULL

/* ------------------------------------------------------------------ */
/* imagefs_paddr fix (shim boot has no IPL). The shim jumps straight   */
/* to startup_vaddr, bypassing the IPL that normally fills in the      */
/* startup header's imagefs_paddr. Without it startnext finds no next  */
/* program ("No next program to start"). The imagefs follows the       */
/* startup: imagefs_paddr = image_paddr + startup_size. This must run  */
/* in board_init() (called by _main before ws_alloc/syspage), because  */
/* the framework reads the header before main(). Pure memory write;    */
/* no allocation, no UART, safe this early.                            */
/* ------------------------------------------------------------------ */
static void fix_imagefs_paddr(void)
{
    volatile uint32_t *p;
    volatile uint32_t *hdr = NULL;
    for (p = (volatile uint32_t *)QEMU_IMAGE_BASE;
         p < (volatile uint32_t *)(QEMU_IMAGE_BASE + 0x10000); p++) {
        if (*p == 0x00ff7eebU) {
            hdr = p;
            break;
        }
    }
    if (hdr != NULL) {
        hdr[10] = hdr[5] + hdr[8]; /* imagefs_paddr = image_paddr + startup_size */
    }
}

void board_init(void)
{
    fix_imagefs_paddr();
}

/* ------------------------------------------------------------------ */
/* Minimal PL011 output (startup diagnostics only — no framework debug */
/* device setup). QEMU's PL011 powers up ready for TX at 115200 8n1.   */
/* ------------------------------------------------------------------ */
#define PL011_DR    0x00    /* data register */
#define PL011_FR    0x18    /* flag register */
#define PL011_FR_TXFF (1u << 5)   /* transmit FIFO full */

static volatile uint32_t *const uart0 =
    (volatile uint32_t *)QEMU_UART0_BASE;

static void pl011_putc(char c)
{
    /* Wait until TX FIFO has room, then write the byte. */
    while ((uart0[PL011_FR / 4] & PL011_FR_TXFF) != 0)
        ;
    uart0[PL011_DR / 4] = (uint32_t)(unsigned char)c;
}

static void pl011_puts(const char *s)
{
    while (*s) {
        if (*s == '\n')
            pl011_putc('\r');
        pl011_putc(*s++);
    }
}

static void pl011_puthex(uint64_t v)
{
    static const char hexd[] = "0123456789abcdef";
    int i;
    pl011_puts("0x");
    for (i = 60; i >= 0; i -= 4)
        pl011_putc(hexd[(v >> i) & 0xf]);
}

/* ------------------------------------------------------------------ */
/* Minimal FDT parser (big-endian). Only what this board needs:        */
/*   /memory  reg  -> RAM base/size                                    */
/*   intc     reg  -> GICD/GICC base                                   */
/* Returns 0 on success.                                               */
/* ------------------------------------------------------------------ */
#define FDT_MAGIC   0xd00dfeedU
#define FDT_BEGIN_NODE  0x1
#define FDT_END_NODE    0x2
#define FDT_PROP        0x3
#define FDT_NOP         0x4
#define FDT_END         0x9

static uint32_t fdt32(const uint8_t *p)
{
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) |
           ((uint32_t)p[2] << 8) | (uint32_t)p[3];
}

static uint64_t fdt64(const uint8_t *p)
{
    return ((uint64_t)fdt32(p) << 32) | (uint64_t)fdt32(p + 4);
}

/* Scan RAM for the FDT magic. QEMU virt places the DTB either near RAM
 * base (raw -kernel boot) or near the top of RAM (shim boot, 0x4f000000
 * for -m 256). The DTB is page-aligned, so a 4 KB step is sufficient and
 * fast (256K iterations worst case over 1 GB). */
static const uint8_t *find_dtb(void)
{
    const uint8_t *p;
    const uint8_t *end =
        (const uint8_t *)(QEMU_RAM_BASE + 0x40000000ULL); /* 1 GB window */
    for (p = (const uint8_t *)QEMU_RAM_BASE; p < end; p += 0x1000) {
        if (fdt32(p) == FDT_MAGIC)
            return p;
    }
    return NULL;
}

/* FDT-PROBE (WORKER F, A18, boot 3): the shim ALSO embeds its own copy of
 * the DTB at a fixed address (0x4f000000, see shim-net9.ld: .dtb section).
 * That copy is the one fdt_init() must be given (see main() step 4). */
#define QEMU_DTB_SHIM_BASE 0x4f000000ULL
static const uint8_t *find_dtb_shim(void)
{
    const uint8_t *p = (const uint8_t *)QEMU_DTB_SHIM_BASE;
    if (fdt32(p) == FDT_MAGIC)
        return p;
    return NULL;
}

struct fdt_info {
    uint64_t ram_base;
    uint64_t ram_size;
    uint64_t gicd_base;
    uint64_t gicc_base;
    int      have_ram;
    int      have_gic;
};

/*
 * Walk the DTB structure block. `strings` is the strings block.
 * We look for nodes named "memory" (or "memory@...") and the interrupt
 * controller (compatible "arm,gic-400" / node name "intc@...").
 * #address-cells / #size-cells are taken from the root node (QEMU virt
 * uses 2/2, i.e. 64-bit addresses and sizes).
 */
static int parse_fdt(const uint8_t *dtb, struct fdt_info *info)
{
    uint32_t off_struct, off_strings;
    const uint8_t *s;
    const uint8_t *strings;
    const uint8_t *end;
    uint32_t addr_cells = 2, size_cells = 2;
    int depth = 0;
    int in_memory = 0, in_intc = 0;
    int root_seen = 0;

    if (fdt32(dtb) != FDT_MAGIC)
        return -1;
    off_struct = fdt32(dtb + 8);
    off_strings = fdt32(dtb + 12);
    strings = dtb + off_strings;
    s = dtb + off_struct;
    end = dtb + fdt32(dtb + 4); /* totalsize */

    while (s + 4 <= end) {
        uint32_t tag = fdt32(s);
        s += 4;
        if (tag == FDT_END)
            break;
        if (tag == FDT_BEGIN_NODE) {
            const char *name = (const char *)s;
            size_t nlen = 0;
            depth++;
            while (s + nlen < end && s[nlen] != 0)
                nlen++;
            s += (nlen + 4) & ~3U;
            /* name may be "memory", "memory@40000000", "intc@8000000" */
            in_memory = 0;
            in_intc = 0;
            if (name[0] == 'm' && name[1] == 'e' && name[2] == 'm' &&
                name[3] == 'o' && name[4] == 'r' && name[5] == 'y' &&
                (name[6] == 0 || name[6] == '@'))
                in_memory = 1;
            if (name[0] == 'i' && name[1] == 'n' && name[2] == 't' &&
                name[3] == 'c' &&
                (name[4] == 0 || name[4] == '@'))
                in_intc = 1;
            if (!root_seen) {
                root_seen = 1; /* first node is root; its props follow */
            }
        } else if (tag == FDT_END_NODE) {
            depth--;
            in_memory = 0;
            in_intc = 0;
        } else if (tag == FDT_PROP) {
            uint32_t len, nameoff;
            const char *pname;
            const uint8_t *val;
            if (s + 8 > end)
                break;
            len = fdt32(s);
            nameoff = fdt32(s + 4);
            val = s + 8;
            pname = (const char *)(strings + nameoff);
            if (depth == 1 && pname[0] == '#' &&
                pname[1] == 'a') {
                /* #address-cells */
                if (len >= 4)
                    addr_cells = fdt32(val);
            } else if (depth == 1 && pname[0] == '#' &&
                       pname[1] == 's') {
                /* #size-cells */
                if (len >= 4)
                    size_cells = fdt32(val);
            } else if (in_memory && pname[0] == 'r' && pname[1] == 'e' &&
                       pname[2] == 'g' && pname[3] == 0) {
                /* reg: addr cells + size cells, all big-endian */
                if (addr_cells == 2 && size_cells == 2 && len >= 16) {
                    info->ram_base = fdt64(val);
                    info->ram_size = fdt64(val + 8);
                    info->have_ram = 1;
                } else if (addr_cells == 1 && size_cells == 1 &&
                           len >= 8) {
                    info->ram_base = fdt32(val);
                    info->ram_size = fdt32(val + 4);
                    info->have_ram = 1;
                }
            } else if (in_intc && pname[0] == 'r' && pname[1] == 'e' &&
                       pname[2] == 'g' && pname[3] == 0) {
                /* reg: GICD then GICC (each addr+size) */
                if (addr_cells == 2 && size_cells == 2 && len >= 32) {
                    info->gicd_base = fdt64(val);
                    info->gicc_base = fdt64(val + 16);
                    info->have_gic = 1;
                } else if (addr_cells == 1 && size_cells == 1 &&
                           len >= 16) {
                    info->gicd_base = fdt32(val);
                    info->gicc_base = fdt32(val + 8);
                    info->have_gic = 1;
                }
            }
            s += 8 + ((len + 3) & ~3U);
        } else if (tag == FDT_NOP) {
            /* nothing */
        } else {
            break; /* unknown tag */
        }
    }
    return 0;
}

/* ------------------------------------------------------------------ */
/* Board main() — called by the framework (_main) after cpu_startup()  */
/* and syspage allocation.                                             */
/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* Find the kernel (procnto) entry point by parsing the imagefs.      */
/* The shim boot has no IPL, and the framework never sets startnext's */
/* "next program" field, so the board finds procnto itself: walk the  */
/* imagefs directory for "proc/boot/procnto-smp-instr", read its ELF  */
/* e_entry, and stash it for the handoff. Must run BEFORE init_mmu()  */
/* (MMU off, so the imagefs is read by physical address).             */
/* NOTE: the entry is returned as a PHYSICAL address. The kernel VA    */
/* (0xffffff80...) is unmapped on a shim boot (the framework never    */
/* calls elf_map), so jumping to the VA faults. The kernel entry code  */
/* is position-independent (adr + relative branches only), so entering */
/* at the physical address works: it sets up its own stack/page       */
/* tables and jumps to its VA itself.                                 */
/* ------------------------------------------------------------------ */
static uint64_t kernel_entry;      /* physical entry address */
static uint64_t kernel_entry_va;   /* linked VA (for reference) */

static int streq(const char *a, const char *b)
{
    while (*a && *a == *b) {
        a++;
        b++;
    }
    return *a == *b;
}

static uint64_t find_kernel_entry(void)
{
    volatile uint32_t *p;
    volatile uint32_t *hdr = NULL;
    const uint8_t *imagefs;
    uint32_t dir_off, dir_size, pos, end;
    for (p = (volatile uint32_t *)QEMU_IMAGE_BASE;
         p < (volatile uint32_t *)(QEMU_IMAGE_BASE + 0x10000); p++) {
        if (*p == 0x00ff7eebU) {
            hdr = p;
            break;
        }
    }
    if (hdr == NULL)
        return 0;
    imagefs = (const uint8_t *)(uintptr_t)(hdr[5] + hdr[8]);
    if (imagefs[0] != 'i' || imagefs[1] != 'm' || imagefs[2] != 'a')
        return 0;
    dir_size = (uint32_t)imagefs[12] | ((uint32_t)imagefs[13] << 8) |
               ((uint32_t)imagefs[14] << 16) | ((uint32_t)imagefs[15] << 24);
    dir_off = (uint32_t)imagefs[16] | ((uint32_t)imagefs[17] << 8) |
              ((uint32_t)imagefs[18] << 16) | ((uint32_t)imagefs[19] << 24);
    pos = dir_off;
    end = dir_size;
    while (pos + 24 <= end) {
        uint16_t size = (uint16_t)(imagefs[pos] | (imagefs[pos + 1] << 8));
        uint32_t mode;
        const char *path;
        uint32_t off;
        if (size == 0 || size < 24)
            break;
        mode = (uint32_t)imagefs[pos + 8] | ((uint32_t)imagefs[pos + 9] << 8) |
               ((uint32_t)imagefs[pos + 10] << 16) |
               ((uint32_t)imagefs[pos + 11] << 24);
        if ((mode & 0170000U) == 0100000U) { /* regular file */
            off = (uint32_t)imagefs[pos + 24] |
                  ((uint32_t)imagefs[pos + 25] << 8) |
                  ((uint32_t)imagefs[pos + 26] << 16) |
                  ((uint32_t)imagefs[pos + 27] << 24);
            path = (const char *)(imagefs + pos + 32);
            if (streq(path, "proc/boot/procnto-smp-instr")) {
                const uint8_t *elf = imagefs + off;
                uint64_t entry_va = 0;
                int i, j;
                if (elf[0] == 0x7f && elf[1] == 'E' && elf[2] == 'L' &&
                    elf[3] == 'F') {
                    uint64_t phoff = 0;
                    uint16_t phnum = 0;
                    for (i = 0; i < 8; i++)
                        entry_va |= (uint64_t)elf[24 + i] << (8 * i);
                    kernel_entry_va = entry_va;
                    for (j = 0; j < 8; j++)
                        phoff |= (uint64_t)elf[32 + j] << (8 * j);
                    phnum = (uint16_t)(elf[56] | (elf[57] << 8));
                    for (i = 0; i < phnum; i++) {
                        const uint8_t *ph = elf + phoff + (uint64_t)i * 56;
                        uint32_t type = 0;
                        uint64_t vaddr = 0, paddr = 0;
                        for (j = 0; j < 4; j++)
                            type |= (uint32_t)ph[j] << (8 * j);
                        if (type != 1) /* PT_LOAD only */
                            continue;
                        for (j = 0; j < 8; j++) {
                            vaddr |= (uint64_t)ph[16 + j] << (8 * j);
                            paddr |= (uint64_t)ph[24 + j] << (8 * j);
                        }
                        if (entry_va >= vaddr &&
                            entry_va < vaddr + 0x1000000ULL)
                            return paddr + (entry_va - vaddr);
                    }
                    return 0;
                }
                return 0;
            }
        }
        pos += size;
    }
    return 0;
}

/*
 * Map the kernel (procnto) ELF segments at their linked VAs.
 * The framework never calls elf_map on a shim boot, so the kernel VA
 * (0xffffff80...) is unmapped and the jump to it faults. Parse the
 * procnto program headers from the imagefs and elf_map() each PT_LOAD
 * segment (vaddr -> paddr). Must run AFTER init_mmu() (the MMU mapper
 * is only active then). Returns the number of segments mapped.
 */
static int map_kernel(void)
{
    volatile uint32_t *p;
    volatile uint32_t *hdr = NULL;
    const uint8_t *imagefs;
    uint32_t dir_off, dir_size, pos, end;
    int mapped = 0;
    for (p = (volatile uint32_t *)QEMU_IMAGE_BASE;
         p < (volatile uint32_t *)(QEMU_IMAGE_BASE + 0x10000); p++) {
        if (*p == 0x00ff7eebU) {
            hdr = p;
            break;
        }
    }
    if (hdr == NULL)
        return 0;
    imagefs = (const uint8_t *)(uintptr_t)(hdr[5] + hdr[8]);
    if (imagefs[0] != 'i' || imagefs[1] != 'm' || imagefs[2] != 'a')
        return 0;
    dir_size = (uint32_t)imagefs[12] | ((uint32_t)imagefs[13] << 8) |
               ((uint32_t)imagefs[14] << 16) | ((uint32_t)imagefs[15] << 24);
    dir_off = (uint32_t)imagefs[16] | ((uint32_t)imagefs[17] << 8) |
              ((uint32_t)imagefs[18] << 16) | ((uint32_t)imagefs[19] << 24);
    pos = dir_off;
    end = dir_size;
    while (pos + 24 <= end) {
        uint16_t size = (uint16_t)(imagefs[pos] | (imagefs[pos + 1] << 8));
        uint32_t mode;
        const char *path;
        uint32_t off;
        if (size == 0 || size < 24)
            break;
        mode = (uint32_t)imagefs[pos + 8] | ((uint32_t)imagefs[pos + 9] << 8) |
               ((uint32_t)imagefs[pos + 10] << 16) |
               ((uint32_t)imagefs[pos + 11] << 24);
        if ((mode & 0170000U) == 0100000U) { /* regular file */
            off = (uint32_t)imagefs[pos + 24] |
                  ((uint32_t)imagefs[pos + 25] << 8) |
                  ((uint32_t)imagefs[pos + 26] << 16) |
                  ((uint32_t)imagefs[pos + 27] << 24);
            path = (const char *)(imagefs + pos + 32);
            if (streq(path, "proc/boot/procnto-smp-instr")) {
                const uint8_t *elf = imagefs + off;
                uint64_t phoff = 0;
                uint16_t phnum = 0;
                int i, j;
                if (elf[0] != 0x7f || elf[1] != 'E' || elf[2] != 'L' ||
                    elf[3] != 'F')
                    return 0;
                for (j = 0; j < 8; j++)
                    phoff |= (uint64_t)elf[32 + j] << (8 * j);
                phnum = (uint16_t)(elf[56] | (elf[57] << 8));
                for (i = 0; i < phnum; i++) {
                    const uint8_t *ph = elf + phoff + (uint64_t)i * 56;
                    uint32_t type = 0, flags = 0;
                    uint64_t vaddr = 0, paddr = 0, memsz = 0;
                    for (j = 0; j < 4; j++)
                        type |= (uint32_t)ph[j] << (8 * j);
                    if (type != 1) /* PT_LOAD only */
                        continue;
                    for (j = 0; j < 4; j++)
                        flags |= (uint32_t)ph[4 + j] << (8 * j);
                    for (j = 0; j < 8; j++) {
                        vaddr |= (uint64_t)ph[16 + j] << (8 * j);
                        paddr |= (uint64_t)ph[24 + j] << (8 * j);
                        memsz |= (uint64_t)ph[40 + j] << (8 * j);
                    }
                    /* Map via part.0 directly (elf_map no-ops: the
                     * aarch64_map wrapper's flag pointer is NULL on
                     * a shim boot). Convert p_flags to page flags:
                     * R=0x100, W=0x200, X=0x400. */
                    {
                        uint32_t pf = 0;
                        if (flags & 4)
                            pf |= 0x100;
                        if (flags & 2)
                            pf |= 0x200;
                        if (flags & 1)
                            pf |= 0x400;
                        map_part0(vaddr, paddr, memsz, pf);
                    }
                    mapped++;
                }
                return mapped;
            }
        }
        pos += size;
    }
    return 0;
}

int main(int argc, char **argv, char **envp)
{
    const uint8_t *dtb;
    struct fdt_info info;
    uint64_t gicd, gicc;
    (void)argc;
    (void)argv;
    (void)envp;

    info.ram_base = 0;
    info.ram_size = 0;
    info.gicd_base = 0;
    info.gicc_base = 0;
    info.have_ram = 0;
    info.have_gic = 0;

    /* Syspage section 0 (system_private, 96 B) — normally allocated by
     * init_system_private(), which this shim boot never calls. Allocate
     * it here, first, so kern_syspageptr has a clean home. _main has
     * already run init_syspage_memory (lsp valid); MMU still off, plain
     * RAM writes. */
    pl011_puts("imagelens-startup: syspage build at ");
    pl011_puthex((uint64_t)lsp);
    pl011_puts("\n");
    set_syspage_section((char *)&lsp + 0x10, 96);
    pl011_puts("imagelens-startup: system_private section set\n");

    /* 1. System page + command line. NOTE (Gate 2 debug): init_system_private()
     * triggers a pt_alloc/calloc_ram crash when called before any RAM is
     * registered, so it is deferred until after add_ram() below. The
     * framework _main has already done ws_alloc + init_syspage_memory. */
    /* init_system_private(); -- deferred, see below */

    /* 2. Find + parse the DTB (pure reads, no allocation). */
    dtb = find_dtb();
    if (dtb != NULL) {
        parse_fdt(dtb, &info);
    }

    /* 3. Register RAM BEFORE fdt_init(): fdt_init() maps the DTB via
     * startup_memory_map, which allocates page tables via pt_alloc ->
     * calloc_ram, and calloc_ram fails ("pt_alloc: calloc_ram failed")
     * when no RAM has been registered yet. */
    if (info.have_ram) {
        add_ram(info.ram_base, info.ram_size);
    } else {
        add_ram(QEMU_RAM_BASE, QEMU_RAM_SIZE);
    }

    /* System page + command line: OMITTED for Gate 2 minimal boot.
     * init_system_private() data-aborts (FAR=-1) in this from-scratch
     * startup: it walks startup_info/boot-args that the shim/minimal
     * IFS does not populate the way the framework expects. _main has
     * already done ws_alloc + init_syspage_memory; the kernel handoff
     * does not need the cmdline parse for the minimal image. */

    /* 4. Map the DTB for the framework (now safe: RAM is registered).
     * FDT-PROBE (WORKER F, A18, boot 3): the fdt_init() argument MUST be
     * the SHIM's DTB copy at 0x4f000000, NOT the QEMU DTB at 0x40000000
     * that find_dtb() returns. Proof from boot 2: fdt_init(0x40000000)
     * stored fdt_paddr but left fdt_size=0 — its fdt_check_header failed
     * because add_ram() (step 3) had already run reloc_syspage_memory,
     * which moves the syspage build to RAM base 0x40000000 and overwrites
     * QEMU's DTB there (Gate 2 FIX 2 notes: "menimpa DTB (sudah di-parse,
     * tak berbahaya)" — harmless for the board's own parser, which runs
     * in step 2 before add_ram, but fatal for the framework's fdt_init,
     * which runs here, after add_ram). The shim DTB at 0x4f000000 is
     * untouched (top of RAM, nothing allocates there), so give fdt_init()
     * that address; fdt_asinfo() in the finalisation block then has
     * valid fdt_paddr/fdt_size to register. */
    if (dtb != NULL) {
        const uint8_t *dtb_fw = find_dtb_shim();
        pl011_puts("imagelens-startup: DTB at ");
        pl011_puthex((uint64_t)dtb);
        pl011_puts("\n");
        if (dtb_fw != NULL) {
            extern uint64_t fdt_paddr;
            extern uint64_t fdt_size;
            extern void *fdt;
            pl011_puts("imagelens-startup: FDT-PROBE shim DTB at ");
            pl011_puthex((uint64_t)dtb_fw);
            pl011_puts("\n");
            fdt_init((uint64_t)dtb_fw);
            pl011_puts("imagelens-startup: FDT-PROBE after fdt_init: paddr ");
            pl011_puthex(fdt_paddr);
            pl011_puts(" size ");
            pl011_puthex(fdt_size);
            pl011_puts(" fdt va ");
            pl011_puthex((uint64_t)fdt);
            pl011_puts("\n");
        } else {
            fdt_init((uint64_t)dtb);
        }
        if (info.have_ram) {
            pl011_puts("imagelens-startup: RAM ");
            pl011_puthex(info.ram_base);
            pl011_puts(" + ");
            pl011_puthex(info.ram_size);
            pl011_puts("\n");
        }
        if (info.have_gic) {
            pl011_puts("imagelens-startup: GICD ");
            pl011_puthex(info.gicd_base);
            pl011_puts(" GICC ");
            pl011_puthex(info.gicc_base);
            pl011_puts("\n");
        }
    } else {
        pl011_puts("imagelens-startup: no DTB found, fallback RAM\n");
    }

    /* 3. Interrupt controller — DEFERRED (FIX 6, Gate 2, 10 Dec ~06:00
     * WIB): gic_v2_init() calls callout_io_map() to map the GICD/GICC
     * and store the VAs in gic_gicd_vaddr/gic_gicc_vaddr, which
     * gicd_patch later patches into the interrupt callout code.
     * callout_io_map needs the page tables from init_mmu(); called
     * here (before init_mmu) it returned 0, so gicd_patch patched
     * base 0 into interrupt_unmask_gic_v2 -> the kernel's first
     * interrupt_unmask stored to [0x100] -> SIGSEGV at
     * 0xffffff8040202140 (copied unmask code, all movk immediates 0).
     * The GIC init now runs after init_mmu() below. */
    gicd = info.have_gic ? info.gicd_base : QEMU_GICD_BASE;
    gicc = info.have_gic ? info.gicc_base : QEMU_GICC_BASE;

    /* FIX 4 — kernel debug callout (PL011). Registers the debug device
     * so the kernel's kprintf/display_msg output reaches the serial
     * port. Must run before the syspage finalisation block at the end
     * of main() (alloc_syspage_memory copies + patches the callouts). */
    set_debug(0, debug_devices_pl011, "");
    pl011_puts("imagelens-startup: debug callout set (pl011 0x9000000)\n");

    /* 4. System timer (ARM generic timer).
     * TIMER FIX (10 Dec 2026): init_qtime() hardcodes
     * init_qtime_v8gt(27, 28) — and 27 IS the right tick IRQ: the
     * kernel arms the VIRTUAL timer (CNTV) and the DTB's arch_timer
     * order is the standard secure/non-secure/virtual/hypervisor
     * binding, so PPI 11 = IRQ 27 is the virtual timer. Proved live
     * with gdb: CNTV armed+asserting (ISTATUS=1) and the distributor
     * showed ONLY IRQ 27 pending (ISPENDR0 bit 27). The earlier
     * (29,30)/(30,29) attempts enabled the wrong IRQ in the
     * distributor and still hung. The tick IRQ was never the problem
     * — the missing GIC CPU-interface enable (below) was. Call
     * init_qtime_v8gt() directly so the numbers are explicit here. */
    init_qtime_v8gt(27, 28);
    pl011_puts("imagelens-startup: qtime init done (timer 27/28)\n");

    /* 5. CPU / cache / MMU / hardware info. Find the kernel entry
     * before the MMU goes on (imagefs is read by physical address). */
    kernel_entry = find_kernel_entry();
    if (kernel_entry != 0) {
        pl011_puts("imagelens-startup: procnto entry phys ");
        pl011_puthex(kernel_entry);
        pl011_puts(" va ");
        pl011_puthex(kernel_entry_va);
        pl011_puts("\n");
    } else {
        pl011_puts("imagelens-startup: procnto NOT FOUND in imagefs\n");
    }
    init_cpuinfo();
    init_cacheattr();
    init_mmu();
    init_hwinfo();
    pl011_puts("imagelens-startup: cpu/cache/mmu/hwinfo done\n");

    /* Map the full RAM identity (VA == paddr). init_mmu() only maps
     * the IFS region, so the syspage (built at RAM base 0x40000000)
     * and the DTB are unmapped after it runs and the kernel faults
     * reading the syspage. Map all of RAM RWX via part.0. */
    map_part0(QEMU_RAM_BASE, QEMU_RAM_BASE, QEMU_RAM_SIZE, 0x700);
    pl011_puts("imagelens-startup: RAM mapped\n");

    /* FIX 6 — GIC init AFTER init_mmu() (see note at step 3 above).
     * gic_v2_init() writes the GICD/GICC registers via their PHYSICAL
     * addresses, so identity-map both regions first (the MMU is on
     * now). Its callout_io_map() then allocates real VAs and stores
     * them in gic_gicd_vaddr/gic_gicc_vaddr for gicd_patch. */
    map_part0(gicd, gicd, 0x1000, 0x700);
    map_part0(gicc, gicc, 0x2000, 0x700);
    gic_v2_init(gicd, gicc);
    /* GICC FIX (10 Dec 2026): gic_v2_init() programs ONLY the
     * distributor (GICD) — it never touches the CPU interface
     * (GICC). The per-CPU enable lives in libstartup's
     * gic_v2_gicc_init(), but that symbol is LOCAL and this shim
     * boot skips init_system_private(), so nothing ever calls it.
     * Live gdb probe proved it: GICC_CTLR=0, GICC_PMR=0 while
     * GICD_CTLR=1, the timer PPI enabled and CNTV armed+asserting —
     * so NO interrupt ever reached the CPU. That is why `sleep`
     * hung AND serial input never arrived. Enable the CPU interface
     * here, exactly as gic_v2_gicc_init() does: PMR=0xf0,
     * CTLR=EnableGrp0. Write through the PHYSICAL base: map_part0()
     * identity-mapped it above (gic_gicc_vaddr is a VA for the
     * kernel's page tables, not the startup's — writing through it
     * faults and the boot stops silently after "RAM mapped"). */
    {
        volatile uint32_t *gicc_regs = (volatile uint32_t *)(uintptr_t)gicc;
        gicc_regs[1] = 0xf0;  /* GICC_PMR */
        gicc_regs[0] = 0x1;   /* GICC_CTLR, EnableGrp0 */
        pl011_puts("imagelens-startup: GICC enabled, CTLR=");
        pl011_puthex(gicc_regs[0]);
        pl011_puts(" PMR=");
        pl011_puthex(gicc_regs[1]);
        pl011_puts("\n");
    }
    {
        extern uint64_t gic_gicd_vaddr;
        extern uint64_t gic_gicc_vaddr;
        pl011_puts("imagelens-startup: GICv2 init done, gicd_vaddr ");
        pl011_puthex(gic_gicd_vaddr);
        pl011_puts(" gicc_vaddr ");
        pl011_puthex(gic_gicc_vaddr);
        pl011_puts("\n");
    }

    /* Hand startnext its next program. FIX (Gate 2): the old code read
     * the offset from startnext's `ldr` and wrote to a HARDCODED base
     * 0x40211000 -- but the .data base moved (now .bss base is
     * 0x40213698, .data is elsewhere), so the write missed
     * first_bootstrap_start_vaddr, which stayed -1 and startnext
     * crash()ed with "No next program to start". Assign the variable
     * directly via its symbol; the linker resolves the address.
     *
     * FIX 5 (Gate 2 root cause, gdb+disasm, 10 Dec ~05:30 WIB):
     * hand the kernel its LINKED VA (kernel_entry_va), NOT the
     * physical entry. Handing the phys entry made the CPU execute
     * procnto via the identity RAM mapping; procnto's adrp-based
     * data references then computed addresses off by the seg0/seg1
     * VA<->phys offset difference, so module_init() read the rodata
     * string "kmem_vav" as a function pointer and jumped to
     * 0x7661765f6d656d6b -> synchronous fault -> kern_sync, where it
     * hung with no output (X02=0x7661765f6d656d6b in the QEMU
     * monitor, EL1h sync vector 0x40222200, LR=0x4025d988 = return
     * after module_init's blr). The VA mapping exists (map_kernel()
     * above maps both PT_LOAD segments), and vstart installs the
     * MMU, so jumping to the VA runs procnto at its linked address
     * and all adrp references land correctly. */
    if (kernel_entry != 0) {
        extern uint64_t first_bootstrap_start_vaddr;
        first_bootstrap_start_vaddr = kernel_entry_va;
        pl011_puts("imagelens-startup: next program set (VA)\n");
    }

    /* Map the kernel segments at their linked VAs, else the jump to
     * procnto's VA faults (the VA is unmapped on a shim boot). */
    {
        int n = map_kernel();
        pl011_puts("imagelens-startup: kernel segments mapped ");
        pl011_puthex((uint64_t)n);
        pl011_puts("\n");
    }

    /* The shim jumps straight to startup_vaddr, bypassing the IPL that
     * normally fills in the startup header's imagefs_paddr. Without it
     * startnext finds no next program ("No next program to start").
     * The imagefs follows the startup: imagefs_paddr =
     * image_paddr + startup_size. Locate the header by its signature. */
    {
        volatile uint32_t *p;
        volatile uint32_t *hdr = NULL;
        for (p = (volatile uint32_t *)QEMU_IMAGE_BASE;
             p < (volatile uint32_t *)(QEMU_IMAGE_BASE + 0x10000); p++) {
            if (*p == 0x00ff7eebU) {
                hdr = p;
                break;
            }
        }
        if (hdr != NULL) {
            uint32_t image_paddr = hdr[5];
            uint32_t startup_size = hdr[8];
            uint32_t imagefs = image_paddr + startup_size;
            hdr[10] = imagefs;
            pl011_puts("imagelens-startup: imagefs at ");
            pl011_puthex((uint64_t)imagefs);
            pl011_puts("\n");
        } else {
            pl011_puts("imagelens-startup: startup header not found\n");
        }
    }

    pl011_puts("imagelens-startup: handing off to procnto\n");

    /* --- Syspage finalisation (Gate 2 fix) --- */
    /* init_mmu() has run (page tables live), RAM + kernel are mapped. */
    /* Protect the startup+IFS image from calloc_ram, populate the mem */
    /* section from the asinfo RAM list, then allocate the final       */
    /* syspage (fills the header, sets kern_syspageptr = the VA the    */
    /* kernel will receive in x0). _main then runs write_syspage_memory */
    /* (memmove build -> _syspage_ptr) and startnext hands off.        */
    {
        volatile uint32_t *p;
        volatile uint32_t *hdr = NULL;
        uint64_t section0, kern_sp;
        for (p = (volatile uint32_t *)QEMU_IMAGE_BASE;
             p < (volatile uint32_t *)(QEMU_IMAGE_BASE + 0x10000); p++) {
            if (*p == 0x00ff7eebU) {
                hdr = p;
                break;
            }
        }
        if (hdr != NULL) {
            /* hdr[5]=image_paddr, hdr[9]=stored_size: cover startup+IFS */
            avoid_ram((uint64_t)hdr[5], (uint64_t)hdr[9]);
            pl011_puts("imagelens-startup: image protected\n");
            /* FIX 7 (Gate 2 root cause, gdb+disasm, 10 Dec ~06:30 WIB):
             * register the IFS in asinfo as "imagefs". The kernel's
             * bootimage_start() searches the syspage asinfo array for
             * an entry named "imagefs"; without it the kernel prints
             * "bootimage: unable to find IFS" and shuts down. The
             * official init_system_private() does this as_add (start
             * = image_paddr+startup_size, end = start+u32[imagefs+8]
             * -1, attr 0, name "imagefs", owner 0xffff = no parent),
             * but this shim boot omits init_system_private(), so the
             * board must do it here, before add_sysram() /
             * alloc_syspage_memory() copy asinfo into the syspage. */
            {
                uint64_t ifs_paddr = (uint64_t)hdr[5] + (uint64_t)hdr[8];
                uint32_t ifs_size = *(volatile uint32_t *)(ifs_paddr + 8);
                extern int as_add(uint64_t start, uint64_t end,
                                  uint32_t attr, const char *name,
                                  uint32_t owner);
                as_add(ifs_paddr, ifs_paddr + ifs_size - 1, 0,
                       "imagefs", 0xffff);
                pl011_puts("imagelens-startup: imagefs asinfo at ");
                pl011_puthex(ifs_paddr);
                pl011_puts(" size ");
                pl011_puthex(ifs_size);
                pl011_puts("\n");
            }
            /* FDT-PROBE (WORKER F, A18, 10 Des 2026) — ONE precise fix:
             * register the DTB in syspage asinfo as "fdt" via the official
             * framework helper fdt_asinfo() (libstartup.a, fdt_init.c).
             * Disassembly proof: fdt_asinfo() (void, no args) reads the
             * globals fdt/fdt_paddr/fdt_size set by fdt_init() (already
             * called above), then as_add_containing(fdt_paddr,
             * fdt_paddr+fdt_size-1, attr=0, name="fdt", owner=?) and
             * reserves the DTB range via alloc_ram(fdt_paddr, fdt_size,
             * 1) so calloc_ram never overwrites the DTB. mods-fdt (the
             * io-sock FDT module) looks the DTB up by this asinfo entry;
             * without it the FDT is invisible to userspace even though
             * the startup itself parsed it. Must run here — before
             * add_sysram()/alloc_syspage_memory() copy asinfo into the
             * final syspage — exactly like the imagefs as_add above. */
            {
                extern void fdt_asinfo(void);
                extern uint64_t fdt_paddr;
                extern uint64_t fdt_size;
                extern void *fdt;
                pl011_puts("imagelens-startup: FDT-PROBE fdt_paddr ");
                pl011_puthex(fdt_paddr);
                pl011_puts(" size ");
                pl011_puthex(fdt_size);
                pl011_puts(" fdt va ");
                pl011_puthex((uint64_t)fdt);
                pl011_puts("\n");
                fdt_asinfo();
                pl011_puts("imagelens-startup: FDT-PROBE fdt_asinfo done\n");
            }
        }
        add_sysram();
        pl011_puts("imagelens-startup: sysram added\n");
        {
            /* FIX (Gate 2 root cause, gdb+disasm): cpu_alloc_syspage_memory
             * reads system_private.pagesize (+8) as the calloc_ram ALIGN.
             * init_system_private() is omitted in this shim boot, so the
             * struct is all zeros -> align=0 -> calloc_ram returns 0 ->
             * _syspage_ptr=0 -> syspage never copied to its final VA ->
             * kernel reads zeros and stays silent. Set pagesize=0x1000
             * (and cpupage_spacing=0x1000) before alloc_syspage_memory. */
            uint64_t s0 = *(volatile uint64_t *)((char *)&lsp + 0x10);
            *(volatile uint32_t *)(s0 + 0) = 0x1000;   /* cpupage_spacing */
            *(volatile uint32_t *)(s0 + 8) = 0x1000;   /* pagesize */
            pl011_puts("imagelens-startup: system_private pagesize set, section0 ");
            pl011_puthex(s0);
            pl011_puts("\n");
        }
        alloc_syspage_memory();
        pl011_puts("imagelens-startup: syspage allocated, _syspage_ptr ");
        pl011_puthex((uint64_t)_syspage_ptr);
        pl011_puts(" (&_syspage_ptr ");
        pl011_puthex((uint64_t)&_syspage_ptr);
        pl011_puts(")\n");
        pl011_puts("imagelens-startup: lsp+0x118 (calloc result) ");
        pl011_puthex(*(volatile uint64_t *)((char *)&lsp + 0x118));
        pl011_puts("\n");
        pl011_puts("imagelens-startup: lsp (build addr) ");
        pl011_puthex((uint64_t)lsp);
        pl011_puts(" section0 ");
        pl011_puthex(*(volatile uint64_t *)((char *)&lsp + 0x10));
        pl011_puts("\n");
        section0 = *(volatile uint64_t *)((char *)&lsp + 0x10);
        kern_sp = *(volatile uint64_t *)(section0 + 56);
        pl011_puts("imagelens-startup: kern_syspageptr ");
        pl011_puthex(kern_sp);
        pl011_puts("\n");
    }

    return 0;
}

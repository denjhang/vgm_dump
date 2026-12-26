/* Run only the sound routines of the two supported local cartridges. */
#include "z80/z80.h"
#include <stdlib.h>
#include <string.h>

static uint8_t rom[1024 * 1024], ram[8192];
static z80 cpu;
static FILE *stream;

static uint8_t read_byte(void *context, uint16_t address) {
    (void)context;
    if (address >= 0xc000) return ram[address & 8191];
    if (address < 0x4000) return rom[address];
    unsigned bank = ram[address < 0x8000 ? 8190 : 8191] & 63;
    return rom[bank * 16384 + (address & 0x3fff)];
}

static void write_byte(void *context, uint16_t address, uint8_t value) {
    (void)context;
    if (address >= 0xc000) ram[address & 8191] = value;
}

static uint8_t input(z80 *z, uint8_t port) {
    (void)z;
    (void)port;
    return 0xff;
}

static void emit(uint8_t data) {
    if (fputc(data, stream) == EOF) exit(2);
}

static void output(z80 *z, uint8_t port, uint8_t data) {
    (void)z;
    if (port != 6 && port != 0x7e && port != 0x7f) {
        fprintf(stderr, "Unexpected port %02x\n", port);
        exit(3);
    }
    emit(port == 6 ? 0x4f : 0x50);
    emit(data);
}

static void call(uint16_t entry) {
    cpu.sp = 0xdbfe;
    ram[0x1bfe] = ram[0x1bff] = 0xff;
    cpu.pc = entry;
    for (int i = 0; i < 20000; ++i) {
        z80_step(&cpu);
        if (cpu.pc == 0xffff) return;
    }
    fprintf(stderr, "Driver did not return from %04x\n", entry);
    exit(4);
}

int main(int argc, char **argv) {
    if (argc != 5) return 1;
    int aleste = strcmp(argv[1], "gga3") == 0;
    if (!aleste && strcmp(argv[1], "ffs") != 0) return 1;
    int id = atoi(argv[2]), frames = atoi(argv[3]), intro = atoi(argv[4]);
    if (id < 1 || id > 19 || frames < 1 || frames > 20000 ||
        intro < -1 || intro >= frames) return 1;
    FILE *in = fopen("image", "rb");
    size_t size = aleste ? 917504 : 524288;
    if (!in || fread(rom, 1, size, in) != size || fgetc(in) != EOF) return 2;
    fclose(in);
    stream = fopen("commands", "wb");
    if (!stream) return 2;
    z80_init(&cpu);
    cpu.read_byte = read_byte;
    cpu.write_byte = write_byte;
    cpu.port_in = input;
    cpu.port_out = output;
    if (aleste) {
        ram[8190] = 3;
        ram[8191] = 2;
        call(0x4000);
        /* Index 19 is the extra-life jingle, effect 02. */
        cpu.a = id == 19 ? 16 : 4;
        cpu.c = id == 19 ? 2 : id;
        call(0x4003);
    } else {
        ram[8190] = 30;
        ram[8191] = 31;
        ram[0x1e04] = 0x80 + id;
    }
    for (int i = 0; i < frames; i++) {
        /* The first logged frame includes any driver initialisation writes. */
        if (i == intro) printf("%ld\n", i == 0 ? 0L : ftell(stream));
        call(aleste ? 0x4006 : 0x4d73);
        emit(0x62);
    }
    emit(0x66);
    return fclose(stream) == 0 ? 0 : 2;
}

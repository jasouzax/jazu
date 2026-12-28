#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <ctype.h>

static char *get_program_name(char *path) {
    char *p = strrchr(path, '/');
    return p ? p + 1 : path;
}

static unsigned char *read_entire_stream(FILE *fp, size_t *out_len) {
    size_t cap = 65536, len = 0;
    unsigned char *buf = (unsigned char *)malloc(cap);
    if (!buf) return NULL;
    while (!feof(fp) && !ferror(fp)) {
        if (len + 4096 > cap) {
            cap *= 2;
            unsigned char *nb = (unsigned char *)realloc(buf, cap);
            if (!nb) { free(buf); return NULL; }
            buf = nb;
        }
        size_t n = fread(buf + len, 1, 4096, fp);
        len += n;
    }
    buf[len] = '\0';
    if (out_len) *out_len = len;
    return buf;
}

static unsigned char *read_input(const char *path, size_t *out_len) {
    FILE *fp = NULL;
    if (!path || strcmp(path, "-") == 0) {
        fp = stdin;
    } else {
        fp = fopen(path, "rb");
        if (!fp) {
            fprintf(stderr, "Cannot open '%s'\n", path);
            return NULL;
        }
    }
    unsigned char *buf = read_entire_stream(fp, out_len);
    if (fp != stdin) fclose(fp);
    return buf;
}

/* ========================================================================= */
/* Command: iat (Iso9660 Analyzer Tool)                                      */
/* ========================================================================= */
static int cmd_iat(int argc, char **argv) {
    const char *input_file = NULL;
    const char *output_file = NULL;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "-V") == 0 || strcmp(argv[i], "--version") == 0) {
            printf("Iso9660 Analyzer Tool 0.1.7\n");
            return 0;
        }
        if (strcmp(argv[i], "-h") == 0 || strcmp(argv[i], "--help") == 0) {
            printf("Iso9660 Analyzer Tool 0.1.7\n\n"
                   "iat is a tool for detecting the structure of many types of image file.\n\n"
                   "Usage: iat -i [option]\n\n"
                   "  -h, --help                 Print help and exit\n"
                   "  -V, --version              Print version and exit\n\n"
                   "OPTIONS:\n"
                   "  -i, --input=image input    A string option for a filename\n"
                   "  -o, --output=image output  A string option for a filename\n"
                   "      --debug                debug image\n\n"
                   " Group: Convertion\n"
                   "      --cue                  Create Cuesheet of your image\n"
                   "      --toc                  Create TOC of your image\n"
                   "      --iso                  Create ISO9660 image\n");
            return 0;
        }
        if (strcmp(argv[i], "-i") == 0 && i + 1 < argc) {
            input_file = argv[++i];
        } else if (strncmp(argv[i], "--input=", 8) == 0) {
            input_file = argv[i] + 8;
        } else if (strcmp(argv[i], "-o") == 0 && i + 1 < argc) {
            output_file = argv[++i];
        } else if (strncmp(argv[i], "--output=", 9) == 0) {
            output_file = argv[i] + 9;
        } else if (argv[i][0] != '-') {
            if (!input_file) input_file = argv[i];
            else if (!output_file) output_file = argv[i];
        }
    }

    if (!input_file) {
        fprintf(stderr, "iat: missing input image file (use -i <file>)\n");
        return 1;
    }

    size_t in_len = 0;
    unsigned char *in_data = read_input(input_file, &in_len);
    if (!in_data) return 1;

    /* Detect sector size and payload offset */
    int sector_size = 2048;
    int payload_offset = 0;

    /* Check sector 16 (ISO 9660 Primary Volume Descriptor: 0x01 'CD001') */
    if (in_len >= 16 * 2048 + 5 && memcmp(in_data + 16 * 2048 + 1, "CD001", 5) == 0) {
        sector_size = 2048;
        payload_offset = 0;
    } else if (in_len >= 16 * 2352 + 16 + 5 && memcmp(in_data + 16 * 2352 + 16 + 1, "CD001", 5) == 0) {
        sector_size = 2352;
        payload_offset = 16;
    } else if (in_len >= 16 * 2336 + 8 + 5 && memcmp(in_data + 16 * 2336 + 8 + 1, "CD001", 5) == 0) {
        sector_size = 2336;
        payload_offset = 8;
    } else if (in_len >= 2352) {
        /* Default to raw BIN sector */
        sector_size = 2352;
        payload_offset = 16;
    }

    size_t num_sectors = in_len / sector_size;
    printf("Detecting image file: %s (%zu bytes)\n", input_file, in_len);
    printf("Detected sector size: %d bytes, payload offset: %d bytes\n", sector_size, payload_offset);
    printf("Total sectors: %zu (ISO data: %zu bytes)\n", num_sectors, num_sectors * 2048);

    FILE *out = stdout;
    if (output_file && strcmp(output_file, "-") != 0) {
        out = fopen(output_file, "wb");
        if (!out) {
            fprintf(stderr, "iat: cannot open output '%s'\n", output_file);
            free(in_data);
            return 1;
        }
    }

    /* Extract standard 2048-byte user data sectors */
    for (size_t s = 0; s < num_sectors; s++) {
        const unsigned char *sec = in_data + s * sector_size;
        fwrite(sec + payload_offset, 1, 2048, out);
    }
    fflush(out);

    if (out != stdout) {
        fclose(out);
        printf("ISO 9660 image written successfully to '%s'.\n", output_file);
    }

    free(in_data);
    return 0;
}

int main(int argc, char **argv) {
    char *pname = get_program_name(argv[0]);
    int ret = 1;

    if (strcmp(pname, "iat") == 0) {
        ret = cmd_iat(argc, argv);
    } else if (argc > 1) {
        if (strcmp(argv[1], "iat") == 0) ret = cmd_iat(argc - 1, argv + 1);
        else {
            fprintf(stderr, "disk_archive_suite: unknown command '%s'\n", argv[1]);
        }
    } else {
        fprintf(stderr, "disk_archive_suite: unknown command '%s'\nAvailable: iat\n", pname);
    }

    fflush(stdout);
    fflush(stderr);
    return ret;
}


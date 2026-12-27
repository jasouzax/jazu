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

/* ========================================================================= */
/* 2. Lisp / Scheme S-Expression Evaluator                                   */
/* ========================================================================= */
static long eval_lisp_sexpr(const char *sexpr);

static long eval_lisp_expr(const char *str) {
    const char *p = str;
    while (*p && isspace((unsigned char)*p)) p++;
    if (*p == '\0') return 0;

    if (*p == '(') {
        p++;
        while (*p && isspace((unsigned char)*p)) p++;
        /* Check operator */
        char op = *p;
        if (op == '+' || op == '-' || op == '*' || op == '/') {
            p++;
            long res = (op == '*' || op == '/') ? 1 : 0;
            int first = 1;
            while (*p && *p != ')') {
                while (*p && isspace((unsigned char)*p)) p++;
                if (*p == ')' || *p == '\0') break;

                long val = 0;
                if (*p == '(') {
                    const char *sub_start = p;
                    int depth = 1;
                    p++;
                    while (*p && depth > 0) {
                        if (*p == '(') depth++;
                        else if (*p == ')') depth--;
                        p++;
                    }
                    size_t slen = p - sub_start;
                    char *sub = (char *)malloc(slen + 1);
                    strncpy(sub, sub_start, slen);
                    sub[slen] = '\0';
                    val = eval_lisp_expr(sub);
                    free(sub);
                } else if (isdigit((unsigned char)*p) || (*p == '-' && isdigit((unsigned char)p[1]))) {
                    char *end = NULL;
                    val = strtol(p, &end, 10);
                    p = end;
                } else {
                    p++;
                }

                if (op == '+') res += val;
                else if (op == '-') res = first ? val : (res - val);
                else if (op == '*') res *= val;
                else if (op == '/') res = (val != 0) ? (first ? val : (res / val)) : 0;
                first = 0;
            }
            return res;
        }

        /* print */
        if (strncmp(p, "print", 5) == 0 || strncmp(p, "display", 7) == 0) {
            p += (strncmp(p, "print", 5) == 0) ? 5 : 7;
            while (*p && isspace((unsigned char)*p)) p++;
            if (*p == '"') {
                p++;
                while (*p && *p != '"') {
                    putchar(*p++);
                }
                putchar('\n');
                fflush(stdout);
            } else {
                long v = eval_lisp_expr(p);
                printf("%ld\n", v);
                fflush(stdout);
            }
            return 0;
        }
    }

    if (isdigit((unsigned char)*p) || (*p == '-' && isdigit((unsigned char)p[1]))) {
        return atol(p);
    }
    return 0;
}

static int cmd_lisp(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "-v") == 0 || strcmp(argv[i], "--version") == 0) {
            printf("Mini-Scheme / Lisp 1.0 (WASM build for Jazui Desktop)\n");
            return 0;
        }
        if (strcmp(argv[i], "-e") == 0 && i + 1 < argc) {
            long res = eval_lisp_expr(argv[++i]);
            if (!strstr(argv[i], "print") && !strstr(argv[i], "display")) {
                printf("%ld\n", res);
                fflush(stdout);
            }
            return 0;
        }
    }
    printf("Mini-Scheme / Lisp 1.0 (WASM build for Jazui Desktop)\n");
    return 0;
}

/* ========================================================================= */
/* 3. Vintage BASIC Interpreter                                              */
/* ========================================================================= */
static int cmd_basic(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "-v") == 0 || strcmp(argv[i], "--version") == 0) {
            printf("Vintage BASIC 1.0 (WASM build for Jazui Desktop)\n");
            return 0;
        }
        if (strcmp(argv[i], "-e") == 0 && i + 1 < argc) {
            char *dup = strdup(argv[++i]);
            char *saveptr = NULL;
            char *line = strtok_r(dup, "\n\r:", &saveptr);
            long vars[26] = {0};

            while (line) {
                while (isspace((unsigned char)*line)) line++;
                /* Skip line numbers */
                while (isdigit((unsigned char)*line)) line++;
                while (isspace((unsigned char)*line)) line++;

                if (strncmp(line, "PRINT", 5) == 0) {
                    const char *p = line + 5;
                    while (isspace((unsigned char)*p)) p++;
                    if (*p == '"') {
                        p++;
                        while (*p && *p != '"') putchar(*p++);
                        putchar('\n');
                    } else if (isalpha((unsigned char)*p) && isupper((unsigned char)*p)) {
                        char v1 = *p++;
                        while (isspace((unsigned char)*p)) p++;
                        if (*p == '+') {
                            p++;
                            while (isspace((unsigned char)*p)) p++;
                            if (isalpha((unsigned char)*p) && isupper((unsigned char)*p)) {
                                char v2 = *p;
                                printf("%ld\n", vars[v1 - 'A'] + vars[v2 - 'A']);
                            }
                        } else {
                            printf("%ld\n", vars[v1 - 'A']);
                        }
                    }
                    fflush(stdout);
                } else if (isalpha((unsigned char)*line) && isupper((unsigned char)*line)) {
                    char v = *line;
                    char *eq = strchr(line, '=');
                    if (eq) {
                        vars[v - 'A'] = atol(eq + 1);
                    }
                }
                line = strtok_r(NULL, "\n\r:", &saveptr);
            }
            free(dup);
            return 0;
        }
    }
    printf("Vintage BASIC 1.0 (WASM build for Jazui Desktop)\n");
    return 0;
}

int main(int argc, char **argv) {
    char *pname = get_program_name(argv[0]);
    int ret = 1;

    if (strcmp(pname, "lisp") == 0) {
        ret = cmd_lisp(argc, argv);
    } else if (strcmp(pname, "basic") == 0) {
        ret = cmd_basic(argc, argv);
    } else if (argc > 1) {
        if (strcmp(argv[1], "lisp") == 0) ret = cmd_lisp(argc - 1, argv + 1);
        else if (strcmp(argv[1], "basic") == 0) ret = cmd_basic(argc - 1, argv + 1);
        else {
            fprintf(stderr, "lang_suite: unknown command '%s'\n", argv[1]);
        }
    } else {
        fprintf(stderr, "lang_suite: unknown command '%s'\nAvailable: lisp, basic\n", pname);
    }

    fflush(stdout);
    fflush(stderr);
    return ret;
}


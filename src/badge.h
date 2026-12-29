#ifndef BADGE_H
#define BADGE_H

#include <stdint.h>

enum { WIDTH = 44, HEIGHT = 11, MAX_FRAMES = 42, MESSAGE_SIZE = 97 };
enum {
    CAT, MARQUEE, SPACE, RAIN,
    LAVA, DEEP, HOURGLASS, WATERFALL, LIGHTNING, WIREFRAME, DISSOLVE, GARDEN, GLITCH, CONTACT, GRAVITY,
    SCENE_COUNT
};
enum { KEY_A = 1, KEY_B = 2 };
enum { LEFT = -1, HORIZONTAL = 0, RIGHT = 1 };

/* Each column has 11 bits, starting with the top LED at bit 0. */
typedef uint16_t Column;
extern int rotation;
void layout(int turn, int scroll_vertical);
void pixel(Column *fb, int x, int y);
void text(Column *fb, int x, int y, const char *s);

void reset(int scene);
char *message(void);
void press(int key, uint32_t tick);
int control(int key);
const Column *render(uint32_t tick);
int period(void);
void environment(uint32_t value);
int gallery_steps(int scene);
void gallery_frame(Column *fb, int scene, uint32_t tick, int a, int b);

#endif

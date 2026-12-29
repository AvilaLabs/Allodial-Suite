/* From Java to Rust and back. */
#include <jni.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

void *keyboard_open(const uint8_t *words, size_t len, const uint8_t *own, size_t own_len);
void keyboard_keys(void *b, const float *at);
void keyboard_mode(void *b, int32_t correct, bool learn);
int32_t keyboard_tap(void *b, float x, float y, bool up, bool again);
void keyboard_put(void *b, uint32_t c, bool instead);
bool keyboard_back(void *b);
bool keyboard_glide(void *b, const float *way, size_t n, int32_t how, float tall);
void keyboard_cloud(void *b, uint8_t letter, float *out);
uint8_t *keyboard_ask(void *b, int32_t what, const uint8_t *arg, size_t len, size_t *out);
void keyboard_free(uint8_t *p, size_t len);

#define CORE(type, name) JNIEXPORT type JNICALL Java_org_avilalabs_allodialkeyboard_Core_##name
#define ON(b) ((void *)(intptr_t)(b))

CORE(jlong, open)(JNIEnv *env, jclass c, jobject words, jbyteArray own) {
    (void)c;
    const uint8_t *w = (*env)->GetDirectBufferAddress(env, words);
    jlong n = (*env)->GetDirectBufferCapacity(env, words);
    jsize len = (*env)->GetArrayLength(env, own);
    uint8_t *o = malloc((size_t)len + 1);
    if (!w || n <= 0 || !o) {
        free(o);
        return 0;
    }
    (*env)->GetByteArrayRegion(env, own, 0, len, (jbyte *)o);
    void *b = keyboard_open(w, (size_t)n, o, (size_t)len);
    free(o);
    return (jlong)(intptr_t)b;
}

CORE(void, keys)(JNIEnv *env, jclass c, jlong b, jfloatArray at) {
    (void)c;
    float v[55];
    if ((*env)->GetArrayLength(env, at) != 55) return;
    (*env)->GetFloatArrayRegion(env, at, 0, 55, v);
    keyboard_keys(ON(b), v);
}

CORE(void, mode)(JNIEnv *env, jclass c, jlong b, jint correct, jboolean learn) {
    (void)env, (void)c;
    keyboard_mode(ON(b), correct, learn);
}

CORE(jint, tap)(JNIEnv *env, jclass c, jlong b, jfloat x, jfloat y, jboolean up, jboolean again) {
    (void)env, (void)c;
    return keyboard_tap(ON(b), x, y, up, again);
}

CORE(void, put)(JNIEnv *env, jclass c, jlong b, jint letter, jboolean instead) {
    (void)env, (void)c;
    keyboard_put(ON(b), (uint32_t)letter, instead);
}

CORE(jboolean, back)(JNIEnv *env, jclass c, jlong b) {
    (void)env, (void)c;
    return keyboard_back(ON(b));
}

CORE(jboolean, glide)(JNIEnv *env, jclass c, jlong b, jfloatArray way, jint n, jint how, jfloat tall) {
    (void)c;
    if (n < 2 || (*env)->GetArrayLength(env, way) / 3 < n) return false;
    float *v = (*env)->GetPrimitiveArrayCritical(env, way, NULL);
    if (!v) return false;
    bool r = keyboard_glide(ON(b), v, (size_t)n, how, tall);
    (*env)->ReleasePrimitiveArrayCritical(env, way, v, JNI_ABORT);
    return r;
}

CORE(void, cloud)(JNIEnv *env, jclass c, jlong b, jint letter, jfloatArray out) {
    (void)c;
    float v[4];
    keyboard_cloud(ON(b), (uint8_t)letter, v);
    (*env)->SetFloatArrayRegion(env, out, 0, 4, v);
}

CORE(jbyteArray, ask)(JNIEnv *env, jclass c, jlong b, jint what, jbyteArray arg) {
    (void)c;
    jsize len = (*env)->GetArrayLength(env, arg);
    uint8_t *in = malloc((size_t)len + 1);
    if (!in) return NULL;
    (*env)->GetByteArrayRegion(env, arg, 0, len, (jbyte *)in);
    size_t n = 0;
    uint8_t *out = keyboard_ask(ON(b), what, in, (size_t)len, &n);
    free(in);
    jbyteArray r = n < INT32_MAX ? (*env)->NewByteArray(env, (jsize)n) : NULL;
    if (r) (*env)->SetByteArrayRegion(env, r, 0, (jsize)n, (const jbyte *)out);
    keyboard_free(out, n);
    return r;
}

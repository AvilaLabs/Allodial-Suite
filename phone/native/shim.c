/* From Java to Rust and back. */
#include <jni.h>
#include <stdint.h>
#include <stdlib.h>

uint8_t *suite_call(uint8_t what, const uint8_t *a, size_t a_len, const uint8_t *b, size_t b_len, size_t *out);
void suite_free(uint8_t *p, size_t len);

static uint8_t *copy(JNIEnv *env, jbyteArray from, size_t *len) {
    jsize n = (*env)->GetArrayLength(env, from);
    uint8_t *to = malloc((size_t)n + 1);
    if (to) (*env)->GetByteArrayRegion(env, from, 0, n, (jbyte *)to);
    *len = (size_t)n;
    return to;
}

JNIEXPORT jbyteArray JNICALL Java_org_avilalabs_allodialsuite_Core_call(JNIEnv *env, jclass c, jint what, jbyteArray a, jbyteArray b) {
    (void)c;
    size_t a_len = 0, b_len = 0, n = 0;
    uint8_t *a_in = copy(env, a, &a_len), *b_in = copy(env, b, &b_len);
    jbyteArray r = NULL;
    if (a_in && b_in) {
        uint8_t *out = suite_call((uint8_t)what, a_in, a_len, b_in, b_len, &n);
        if (n < INT32_MAX) r = (*env)->NewByteArray(env, (jsize)n);
        if (r) (*env)->SetByteArrayRegion(env, r, 0, (jsize)n, (const jbyte *)out);
        suite_free(out, n);
    }
    free(a_in);
    free(b_in);
    return r;
}

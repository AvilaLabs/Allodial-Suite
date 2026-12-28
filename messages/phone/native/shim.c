/* From Java to Rust and back. */
#include <jni.h>
#include <stdint.h>
#include <stdlib.h>

uint8_t *messages_call(const uint8_t *args, size_t len, size_t *out);
void messages_free(uint8_t *p, size_t len);

JNIEXPORT jbyteArray JNICALL Java_org_avilalabs_allodialmessages_Core_call(JNIEnv *env, jclass c, jbyteArray args) {
    (void)c;
    jsize len = (*env)->GetArrayLength(env, args);
    uint8_t *in = malloc((size_t)len + 1);
    if (!in) return NULL;
    (*env)->GetByteArrayRegion(env, args, 0, len, (jbyte *)in);
    size_t n = 0;
    uint8_t *out = messages_call(in, (size_t)len, &n);
    free(in);
    jbyteArray r = n < INT32_MAX ? (*env)->NewByteArray(env, (jsize)n) : NULL;
    if (r) (*env)->SetByteArrayRegion(env, r, 0, (jsize)n, (const jbyte *)out);
    messages_free(out, n);
    return r;
}

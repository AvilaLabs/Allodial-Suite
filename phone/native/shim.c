/* From Java to Rust and back, and from Rust to Java for the one thing that only another process may do. */
#include <jni.h>
#include <stdint.h>
#include <stdlib.h>

uint8_t *suite_call(uint8_t what, const uint8_t *a, size_t a_len, const uint8_t *b, size_t b_len, size_t *out);
void suite_free(uint8_t *p, size_t len);

/* The way back, for a connection. The first call from Java brings what that needs, and nothing is dialed before one. */
static JavaVM *vm;
static jclass core;
static jmethodID dial;

static void remember(JNIEnv *env, jclass c) {
    if (dial) return;
    (*env)->GetJavaVM(env, &vm);
    core = (*env)->NewGlobalRef(env, c);
    dial = (*env)->GetStaticMethodID(env, c, "dial", "([B)[B");
}

/* The answer of Java is one byte that says how it went and then the number of the connection, or why there is none. */
int32_t suite_dial(const uint8_t *address, size_t len, uint8_t *why, size_t room) {
    JNIEnv *env = NULL;
    int32_t r = -1;
    int mine = (*vm)->GetEnv(vm, (void **)&env, JNI_VERSION_1_6) != JNI_OK;
    if (mine && (*vm)->AttachCurrentThread(vm, &env, NULL) != JNI_OK) return -1;
    if ((*env)->PushLocalFrame(env, 4) == 0) {
        jbyteArray to = (*env)->NewByteArray(env, (jsize)len), got = NULL;
        if (to) {
            (*env)->SetByteArrayRegion(env, to, 0, (jsize)len, (const jbyte *)address);
            got = (*env)->CallStaticObjectMethod(env, core, dial, to);
        }
        if ((*env)->ExceptionCheck(env)) {
            (*env)->ExceptionClear(env);
            got = NULL;
        }
        jsize n = got ? (*env)->GetArrayLength(env, got) : 0;
        uint8_t how = 1, b[4];
        if (n > 0) (*env)->GetByteArrayRegion(env, got, 0, 1, (jbyte *)&how);
        if (n == 5 && how == 0) {
            (*env)->GetByteArrayRegion(env, got, 1, 4, (jbyte *)b);
            r = (int32_t)((uint32_t)b[0] << 24 | (uint32_t)b[1] << 16 | (uint32_t)b[2] << 8 | b[3]);
        } else if (n > 1 && how != 0) {
            jsize m = n - 1 < (jsize)room ? n - 1 : (jsize)room;
            (*env)->GetByteArrayRegion(env, got, 1, m, (jbyte *)why);
            r = -1 - m;
        }
        (*env)->PopLocalFrame(env, NULL);
    }
    if (mine) (*vm)->DetachCurrentThread(vm);
    return r;
}

static uint8_t *copy(JNIEnv *env, jbyteArray from, size_t *len) {
    jsize n = (*env)->GetArrayLength(env, from);
    uint8_t *to = malloc((size_t)n + 1);
    if (to) (*env)->GetByteArrayRegion(env, from, 0, n, (jbyte *)to);
    *len = (size_t)n;
    return to;
}

JNIEXPORT jbyteArray JNICALL Java_org_avilalabs_allodialsuite_Core_call(JNIEnv *env, jclass c, jint what, jbyteArray a, jbyteArray b) {
    remember(env, c);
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

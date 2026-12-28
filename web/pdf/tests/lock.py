# Locks PDFs with libqpdf, so that the files to open come from another program. Reads a list of jobs as JSON.
import ctypes, ctypes.util, json, sys

name = ctypes.util.find_library('qpdf')
if not name:
    sys.exit(3)
q = ctypes.CDLL(name)
q.qpdf_init.restype = ctypes.c_void_p
q.qpdf_get_error.restype = ctypes.c_void_p
q.qpdf_get_error.argtypes = [ctypes.c_void_p]
q.qpdf_get_error_full_text.restype = ctypes.c_char_p
q.qpdf_get_error_full_text.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
q.qpdf_cleanup.argtypes = [ctypes.POINTER(ctypes.c_void_p)]


def p(d):
    return ctypes.c_void_p(d)


for j in json.load(sys.stdin):
    d = q.qpdf_init()
    user, owner = (ctypes.c_char_p(bytes.fromhex(j.get(k, ''))) for k in ('user', 'owner'))
    q.qpdf_read(p(d), j['from'].encode(), None)
    q.qpdf_init_write(p(d), j['to'].encode())
    r, may, meta = j['r'], 1 if j.get('may', True) else 0, 1 if j.get('meta', True) else 0
    most = 0 if may else 2  # printing: all or nothing
    q.qpdf_set_object_stream_mode(p(d), 2 if j.get('packs') else 0)
    if j.get('fast'):
        q.qpdf_set_linearization(p(d), 1)
    if r == 0:
        q.qpdf_set_preserve_encryption(p(d), 0)
    elif r == 2:
        q.qpdf_set_r2_encryption_parameters_insecure(p(d), user, owner, may, may, may, may)
    elif r == 3:
        q.qpdf_set_r3_encryption_parameters_insecure(p(d), user, owner, 1, may, may, may, may, may, most)
    elif r == 4:
        q.qpdf_set_r4_encryption_parameters_insecure(p(d), user, owner, 1, may, may, may, may, may, most, meta, 1 if j.get('aes') else 0)
    else:
        f = q.qpdf_set_r5_encryption_parameters2 if r == 5 else q.qpdf_set_r6_encryption_parameters2
        f(p(d), user, owner, 1, may, may, may, may, may, most, meta)
    if q.qpdf_write(p(d)) > 1:
        print(q.qpdf_get_error_full_text(p(d), p(q.qpdf_get_error(p(d)))).decode(), file=sys.stderr)
        sys.exit(1)
    h = ctypes.c_void_p(d)
    q.qpdf_cleanup(ctypes.byref(h))

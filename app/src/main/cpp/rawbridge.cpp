// Cầu nối JNI tới LibRaw: làm đúng việc dcraw_emu / simple_dcraw của bản Windows, nhưng trong tiến trình app.
#include <jni.h>
#include <memory>
#include <new>
#include <string>
#include <chrono>
#include <android/log.h>

#ifndef HAVE_LIBRAW
#define HAVE_LIBRAW 0
#endif

#if HAVE_LIBRAW
#include "libraw/libraw.h"
#endif

namespace {
thread_local bool g_dataError = false;

struct JStr {
    JNIEnv* env; jstring s; const char* c;
    JStr(JNIEnv* e, jstring str) : env(e), s(str), c(e->GetStringUTFChars(str, nullptr)) {}
    ~JStr() { if (c) env->ReleaseStringUTFChars(s, c); }
};

#if HAVE_LIBRAW
// LibRaw in "data corrupted at…" nhưng vẫn báo thành công → ảnh ra là rác: bắt bằng callback lỗi dữ liệu.
// Lấy đúng kiểu hàm từ typedef data_callback của bản LibRaw đang dùng.
template <class R, class... A>
R (*makeErrorCallback(R (*)(A...)))(A...) {
    return [](A...) -> R { g_dataError = true; };
}

int mapErr(int r) { return r < 0 ? r : -2000 - r; } // mã dương (errno khi ghi file) → âm riêng

struct StepTimer { // ghi thời gian từng bước vào logcat (thẻ AutoColorRaw)
    std::chrono::steady_clock::time_point t = std::chrono::steady_clock::now();
    void lap(const char* what) {
        auto n = std::chrono::steady_clock::now();
        __android_log_print(ANDROID_LOG_INFO, "AutoColorRaw", "%s %lld ms", what,
                            (long long)std::chrono::duration_cast<std::chrono::milliseconds>(n - t).count());
        t = n;
    }
};
#endif
} // namespace

extern "C" JNIEXPORT jint JNICALL
Java_vn_autocolor_mobile_NativeRaw_nativeAvailable(JNIEnv*, jclass) { return HAVE_LIBRAW; }

// 0 = ổn, 1 = dữ liệu hỏng, âm = lỗi LibRaw. Tham số = dcraw_emu -w -o 1 -q 2 -H 2 -4 -Z out.ppm
extern "C" JNIEXPORT jint JNICALL
Java_vn_autocolor_mobile_NativeRaw_nativeDecode(JNIEnv* env, jclass, jstring jin, jstring jout) {
#if HAVE_LIBRAW
    JStr in(env, jin), out(env, jout);
    std::unique_ptr<LibRaw> lr(new (std::nothrow) LibRaw());
    if (!lr) return -100;
    auto& p = lr->imgdata.params;
    p.use_camera_wb = 1;      // -w   cân bằng trắng của máy
    p.output_color = 1;       // -o 1 sRGB
    p.user_qual = 2;          // -q 2 PPG
    p.highlight = 2;          // -H 2 khôi phục vùng sáng "blend"
    p.output_bps = 16;        // -4   16-bit tuyến tính, không tự kéo sáng
    p.gamm[0] = 1.0; p.gamm[1] = 1.0;
    p.no_auto_bright = 1;
    p.output_tiff = 0;        // PPM
    g_dataError = false;
    lr->set_dataerror_handler(makeErrorCallback(static_cast<data_callback>(nullptr)), nullptr);
    StepTimer st;
    int r = lr->open_file(in.c);
    if (r != LIBRAW_SUCCESS) return mapErr(r);
    st.lap("open_file");
    if ((r = lr->unpack()) != LIBRAW_SUCCESS) return mapErr(r);
    st.lap("unpack");
    if ((r = lr->dcraw_process()) != LIBRAW_SUCCESS) return mapErr(r);
    st.lap("dcraw_process");
    if (g_dataError) return 1;
    if ((r = lr->dcraw_ppm_tiff_writer(out.c)) != LIBRAW_SUCCESS) return mapErr(r);
    st.lap("ppm_writer");
    return g_dataError ? 1 : 0;
#else
    (void)env; (void)jin; (void)jout;
    return -1000;
#endif
}

// Như nativeDecode nhưng giữ ảnh 16-bit trong RAM (dcraw_make_mem_image – cùng dữ liệu với PPM, thứ tự byte của máy)
// thay vì ghi file PPM ~200 MB rồi đọc lại. Trả con trỏ ảnh (>0) hoặc mã lỗi âm;
// meta = {w, h, bits, colors, lỗiDữLiệu, flip}. noFlip: không xoay (chép tuần tự, nhanh); flip của máy ảnh trả trong meta[5]
// để app tự xoay sau khi thu nhỏ – cùng quy ước flip_index của LibRaw.
extern "C" JNIEXPORT jlong JNICALL
Java_vn_autocolor_mobile_NativeRaw_nativeDecodeMem(JNIEnv* env, jclass, jstring jin, jintArray jmeta, jboolean noFlip) {
#if HAVE_LIBRAW
    JStr in(env, jin);
    std::unique_ptr<LibRaw> lr(new (std::nothrow) LibRaw());
    if (!lr) return -100;
    auto& p = lr->imgdata.params;
    p.use_camera_wb = 1; p.output_color = 1; p.user_qual = 2; p.highlight = 2;
    p.output_bps = 16; p.gamm[0] = 1.0; p.gamm[1] = 1.0; p.no_auto_bright = 1; p.output_tiff = 0;
    g_dataError = false;
    lr->set_dataerror_handler(makeErrorCallback(static_cast<data_callback>(nullptr)), nullptr);
    StepTimer st;
    int r = lr->open_file(in.c);
    if (r != LIBRAW_SUCCESS) return mapErr(r);
    const int camFlip = lr->imgdata.sizes.flip;
    if (noFlip) p.user_flip = 0;
    if ((r = lr->unpack()) != LIBRAW_SUCCESS) return mapErr(r);
    st.lap("unpack");
    if ((r = lr->dcraw_process()) != LIBRAW_SUCCESS) return mapErr(r);
    st.lap("dcraw_process");
    libraw_processed_image_t* img = lr->dcraw_make_mem_image(&r);
    if (!img) return mapErr(r ? r : -101);
    st.lap("make_mem_image");
    lr->recycle(); // giải phóng bộ đệm nội bộ của LibRaw ngay, chỉ giữ ảnh kết quả
    jint meta[6] = { img->width, img->height, img->bits, img->colors, g_dataError ? 1 : 0, noFlip ? camFlip : 0 };
    if (img->type != LIBRAW_IMAGE_BITMAP || img->bits != 16 || img->colors != 3) { LibRaw::dcraw_clear_mem(img); return -102; }
    env->SetIntArrayRegion(jmeta, 0, 6, meta);
    return static_cast<jlong>(reinterpret_cast<intptr_t>(img));
#else
    (void)env; (void)jin; (void)jmeta; (void)noFlip;
    return -1000;
#endif
}

extern "C" JNIEXPORT jobject JNICALL
Java_vn_autocolor_mobile_NativeRaw_nativeMemBuffer(JNIEnv* env, jclass, jlong h) {
#if HAVE_LIBRAW
    auto* img = reinterpret_cast<libraw_processed_image_t*>(static_cast<intptr_t>(h));
    return env->NewDirectByteBuffer(img->data, static_cast<jlong>(img->data_size));
#else
    (void)env; (void)h; return nullptr;
#endif
}

extern "C" JNIEXPORT void JNICALL
Java_vn_autocolor_mobile_NativeRaw_nativeMemFree(JNIEnv*, jclass, jlong h) {
#if HAVE_LIBRAW
    if (h > 0) LibRaw::dcraw_clear_mem(reinterpret_cast<libraw_processed_image_t*>(static_cast<intptr_t>(h)));
#else
    (void)h;
#endif
}

// 0 = JPEG, 1 = bitmap (PPM), âm = không có ảnh xem trước. Giống simple_dcraw -e
extern "C" JNIEXPORT jint JNICALL
Java_vn_autocolor_mobile_NativeRaw_nativeThumb(JNIEnv* env, jclass, jstring jin, jstring jout) {
#if HAVE_LIBRAW
    JStr in(env, jin), out(env, jout);
    std::unique_ptr<LibRaw> lr(new (std::nothrow) LibRaw());
    if (!lr) return -100;
    int r = lr->open_file(in.c);
    if (r != LIBRAW_SUCCESS) return mapErr(r);
    if ((r = lr->unpack_thumb()) != LIBRAW_SUCCESS) return mapErr(r);
    const bool jpeg = lr->imgdata.thumbnail.tformat == LIBRAW_THUMBNAIL_JPEG;
    if ((r = lr->dcraw_thumb_writer(out.c)) != LIBRAW_SUCCESS) return mapErr(r);
    return jpeg ? 0 : 1;
#else
    (void)env; (void)jin; (void)jout;
    return -1000;
#endif
}

extern "C" JNIEXPORT jstring JNICALL
Java_vn_autocolor_mobile_NativeRaw_nativeError(JNIEnv* env, jclass, jint code) {
#if HAVE_LIBRAW
    if (code <= -2000) return env->NewStringUTF(("không ghi được file tạm (" + std::to_string(-2000 - code) + ")").c_str());
    return env->NewStringUTF(libraw_strerror(code));
#else
    (void)code;
    return env->NewStringUTF("LibRaw chưa được biên dịch vào bản này");
#endif
}

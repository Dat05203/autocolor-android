cmake_minimum_required(VERSION 3.22.1)
project(rawbridge CXX)

# Mã nguồn LibRaw lấy bằng tools/fetch-libraw.ps1 (third_party/LibRaw). Thiếu thì vẫn build được, RAW dùng ảnh xem trước.
set(LIBRAW_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../../../third_party/LibRaw)

if(EXISTS ${LIBRAW_DIR}/libraw/libraw.h)
    file(GLOB_RECURSE LIBRAW_SRC CONFIGURE_DEPENDS ${LIBRAW_DIR}/src/*.cpp)
    # *_ph.cpp là file giữ chỗ, không có trong danh sách biên dịch của LibRaw (Makefile.am) → bỏ
    list(FILTER LIBRAW_SRC EXCLUDE REGEX ".*_ph\\.cpp$")
    add_library(rawbridge SHARED rawbridge.cpp ${LIBRAW_SRC})
    target_include_directories(rawbridge PRIVATE ${LIBRAW_DIR})
    target_compile_definitions(rawbridge PRIVATE HAVE_LIBRAW=1 USE_ZLIB=1)
    # LibRaw tự bật LIBRAW_USE_OPENMP trên Android; thiếu -fopenmp thì các vòng song song (nội suy PPG, chuyển màu…)
    # chạy một luồng. -static-openmp: gói sẵn libomp, không cần thêm .so.
    target_compile_options(rawbridge PRIVATE -w -O2 -fopenmp)
    target_link_options(rawbridge PRIVATE -fopenmp -static-openmp)
    target_link_libraries(rawbridge z log)
    message(STATUS "rawbridge: LibRaw tai ${LIBRAW_DIR}")
else()
    add_library(rawbridge SHARED rawbridge.cpp)
    target_compile_definitions(rawbridge PRIVATE HAVE_LIBRAW=0)
    target_link_libraries(rawbridge log)
    message(WARNING "rawbridge: KHONG co LibRaw (${LIBRAW_DIR}) - chay tools/fetch-libraw.ps1 de doc RAW day du")
endif()

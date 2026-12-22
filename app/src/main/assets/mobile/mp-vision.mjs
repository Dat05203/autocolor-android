// Lớp bọc MediaPipe (bản gốc ở ./vision_bundle.orig.mjs): trên WebView của điện thoại, ImageSegmenter tạo bằng GPU thì được
// nhưng khi chạy báo RET_CHECK (TensorsToSegmentationCalculator) nên AI tách da / tách người hỏng hẳn. Ép riêng phần này chạy CPU.
export * from './vision_bundle.orig.mjs';
import { ImageSegmenter as Orig } from './vision_bundle.orig.mjs';
export const ImageSegmenter = {
  createFromOptions: (files, o) => Orig.createFromOptions(files, { ...o, baseOptions: { ...o.baseOptions, delegate: 'CPU' } }),
};

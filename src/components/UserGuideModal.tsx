import React from 'react';
import {
  BookOpen,
  Camera,
  Download,
  FileJson,
  KeyRound,
  Layers,
  PlayCircle,
  ShieldCheck,
  X,
} from 'lucide-react';

interface UserGuideModalProps {
  isOpen: boolean;
  isRunningQuickDemo: boolean;
  onClose: () => void;
  onQuickRunDemo: () => void;
  onDownloadBlankSheet: () => void;
  onOpenAiSettings: () => void;
}

export const UserGuideModal: React.FC<UserGuideModalProps> = ({
  isOpen,
  isRunningQuickDemo,
  onClose,
  onQuickRunDemo,
  onDownloadBlankSheet,
  onOpenAiSettings,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-guide-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-3xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-blue-700" aria-hidden="true" />
            <div>
              <h2 id="user-guide-title" className="text-base font-bold text-slate-900">
                Hướng dẫn sử dụng CHAMTN PRO (Tóm tắt 1 trang)
              </h2>
              <p className="text-xs text-slate-500">
                Chấm Phiếu TLTN Toán THPT chuẩn Bộ GD&ĐT 2025 (CV 1239 · mã đề 4 số) · 100% cục bộ trên trình duyệt
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hướng dẫn sử dụng"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto text-xs sm:text-sm text-slate-700">
          {/* Quick Start Action Banner */}
          <div className="p-4 rounded-xl bg-blue-50/80 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-bold text-blue-950">Trải nghiệm nhanh trong 30 giây</div>
              <p className="text-xs text-blue-900">
                Thử ngay toàn bộ luồng chấm OMR thật bằng bộ phiếu mẫu CV 1239 hoặc tải phiếu trắng để in phát cho học sinh.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isRunningQuickDemo}
                onClick={() => {
                  onClose();
                  onQuickRunDemo();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
              >
                <PlayCircle className="w-4 h-4" aria-hidden="true" />
                Chạy thử với dữ liệu mẫu
              </button>
              <button
                type="button"
                onClick={onDownloadBlankSheet}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-4 h-4 text-blue-700" aria-hidden="true" />
                Tải phiếu mẫu trắng
              </button>
            </div>
          </div>

          {/* 4 Structured Guide Sections */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* 1. Quy trình 5 bước */}
            <section className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Layers className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                1. Quy trình chấm 5 bước
              </h3>
              <ol className="list-decimal pl-4 space-y-1 text-xs leading-relaxed">
                <li>
                  <strong>Cấu hình bài thi:</strong> Chọn cấu trúc nhanh (10đ TN, 9đ TN + 1đ TL...), số câu thực dùng và danh sách mã đề 4 số.
                </li>
                <li>
                  <strong>Đáp án nhiều mã đề:</strong> Nhập trực tiếp, nạp file Excel <code className="font-mono">.xlsx/.csv</code>, hoặc dùng AI bóc từ PDF/Word/Ảnh.
                </li>
                <li>
                  <strong>Tải bài làm / Quét Camera:</strong> Kéo thả file PDF nhiều trang, ảnh chụp hoặc quét trực tiếp từng phiếu bằng camera điện thoại.
                </li>
                <li>
                  <strong>Kết quả &amp; Hậu kiểm:</strong> Xem ảnh phiếu đã khoanh 2.5x, chạm sửa nhanh vùng nghi vấn và nhập điểm Tự luận bằng phím <kbd className="px-1 bg-white border border-slate-300 rounded font-mono">Enter</kbd>.
                </li>
                <li>
                  <strong>Xuất file &amp; Thống kê:</strong> Tải trọn bộ PDF bài đã chấm (250 DPI) và Excel bảng điểm chuẩn Việt Nam.
                </li>
              </ol>
            </section>

            {/* 2. Mẹo đặt phiếu khi quét Camera */}
            <section className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Camera className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                2. Mẹo quét trực tiếp bằng Camera cực chuẩn
              </h3>
              <ul className="list-disc pl-4 space-y-1 text-xs leading-relaxed">
                <li>
                  <strong>Đặt phiếu trắng trên mặt bàn tối màu</strong> (gỗ sẫm, bìa đen hoặc thảm tối) để hệ thống nhận diện 4 góc và các ô vuông định vị nhanh, chuẩn xác nhất.
                </li>
                <li>
                  <strong>Giữ phiếu phẳng, tránh bóng tay/bóng đèn gắt</strong> phủ ngang vùng ô tô Phần I–II–III.
                </li>
                <li>
                  Đưa toàn bộ phiếu vào khung ngắm dọc; khi viền khung chuyển <strong>màu xanh lá</strong>, máy tự chụp và chấm ngay trong ~2–4 giây.
                </li>
                <li>
                  Nhấc phiếu cũ ra khỏi khung trước khi đặt phiếu mới để tránh quét trùng.
                </li>
              </ul>
            </section>

            {/* 3. Lưu & mở lại dự án */}
            <section className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <FileJson className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
                3. Lưu &amp; mở lại dự án (.chamtn.json)
              </h3>
              <ul className="list-disc pl-4 space-y-1 text-xs leading-relaxed">
                <li>
                  Ứng dụng <strong>tự động lưu nháp cục bộ</strong> vào IndexedDB mỗi khi bạn sửa đáp án hay hậu kiểm điểm (đóng trình duyệt mở lại không mất bài).
                </li>
                <li>
                  Bấm <strong>Lưu dự án (.chamtn.json)</strong> trên thanh đầu trang để tải file sao lưu toàn bộ kỳ thi về máy tính hoặc gửi sang máy khác.
                </li>
                <li>
                  Bấm <strong>Mở dự án đã lưu</strong> bất cứ lúc nào để tiếp tục chấm hoặc xuất lại PDF/Excel.
                </li>
              </ul>
            </section>

            {/* 4. Cài đặt AI Key tùy chọn */}
            <section className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <KeyRound className="w-4 h-4 text-indigo-700 shrink-0" aria-hidden="true" />
                4. Cài đặt AI cá nhân (BYOK — Tùy chọn)
              </h3>
              <ul className="list-disc pl-4 space-y-1 text-xs leading-relaxed">
                <li>
                  <strong>Không cần API Key</strong> vẫn chấm OMR, nhập đáp án Excel, hậu kiểm và xuất PDF/Excel bình thường 100%.
                </li>
                <li>
                  Nếu muốn <strong>Bóc đáp án từ PDF/Word/Ảnh</strong> hoặc <strong>Đọc gợi ý điểm TL/Họ tên</strong>, lấy khóa tại{' '}
                  <span className="font-mono font-semibold">aistudio.google.com/apikey</span> và dán vào{' '}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAiSettings();
                    }}
                    className="font-bold text-blue-700 underline"
                  >
                    Cài đặt AI (BYOK)
                  </button>.
                </li>
                <li>
                  Các khóa tạo mới từ cuối tháng 5/2026 (có thể bắt đầu bằng <code className="font-mono font-bold">AQ.</code>) có thể cần chờ khoảng <strong>1 phút</strong> trước khi kiểm tra kết nối lần đầu.
                </li>
              </ul>
            </section>
          </div>

          {/* Privacy guarantee */}
          <div className="p-3.5 rounded-lg bg-emerald-50/70 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-950">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong>Bảo mật dữ liệu học sinh:</strong> Ảnh bài làm và điểm học sinh được xử lý cục bộ ngay trên trình duyệt, không tải lên máy chủ lưu trữ. Khi bạn chủ động bấm tính năng AI, chỉ bảng đáp án hoặc vùng ảnh cắt sẽ gửi tới Gemini API bằng khóa cá nhân của bạn.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-bold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            Đã hiểu, bắt đầu sử dụng
          </button>
        </div>
      </div>
    </div>
  );
};

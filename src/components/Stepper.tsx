import React from 'react';
import { Check } from 'lucide-react';
import type { StepId } from '../types';

interface StepperProps {
  currentStep: StepId;
  onSelectStep: (step: StepId) => void;
  summary: {
    examCodesCount: number;
    completedKeysCount: number;
    uploadedSheetsCount: number;
    gradedSheetsCount: number;
    warningSheetsCount: number;
  };
}

const STEPS: Array<{ id: StepId; title: string; shortTitle: string }> = [
  { id: 1, title: 'Cấu hình bài thi', shortTitle: '1. Cấu hình' },
  { id: 2, title: 'Đáp án nhiều mã đề', shortTitle: '2. Đáp án' },
  { id: 3, title: 'Tải bài làm học sinh', shortTitle: '3. Tải bài' },
  { id: 4, title: 'Kết quả & Hậu kiểm', shortTitle: '4. Hậu kiểm' },
  { id: 5, title: 'Xuất file & Thống kê', shortTitle: '5. Thống kê' },
];

export const Stepper: React.FC<StepperProps> = ({
  currentStep,
  onSelectStep,
  summary,
}) => {
  const getStepHint = (stepId: StepId): string => {
    switch (stepId) {
      case 1:
        return `${summary.examCodesCount} mã đề`;
      case 2:
        return `${summary.completedKeysCount}/${summary.examCodesCount} mã đủ`;
      case 3:
        return `${summary.uploadedSheetsCount} phiếu`;
      case 4:
        return summary.warningSheetsCount > 0
          ? `${summary.gradedSheetsCount} bài · ${summary.warningSheetsCount} cảnh báo`
          : `${summary.gradedSheetsCount} bài đã chấm`;
      case 5:
        return 'PDF & Excel';
    }
  };

  return (
    <nav
      aria-label="Quy trình chấm bài 5 bước"
      className="bg-white border-b border-slate-200"
    >
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-2.5 overflow-x-auto">
        <ol className="flex items-center gap-2 min-w-max sm:grid sm:grid-cols-5 sm:min-w-0">
          {STEPS.map((step) => {
            const isActive = currentStep === step.id;
            const isCompleted =
              (step.id === 1 && summary.examCodesCount > 0 && currentStep > 1) ||
              (step.id === 2 &&
                summary.completedKeysCount > 0 &&
                currentStep > 2) ||
              (step.id === 3 && summary.gradedSheetsCount > 0 && currentStep > 3) ||
              (step.id === 4 && summary.gradedSheetsCount > 0 && currentStep > 4);

            return (
              <li key={step.id} className="shrink-0 sm:min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectStep(step.id)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-colors border ${
                    isActive
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                      isActive
                        ? 'bg-white text-blue-700'
                        : isCompleted
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white text-slate-600 border border-slate-300'
                    }`}
                  >
                    {isCompleted && !isActive ? (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      step.id
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold leading-tight whitespace-nowrap truncate">
                      <span className="sm:hidden">{step.shortTitle}</span>
                      <span className="hidden sm:inline">{step.title}</span>
                    </div>
                    <div
                      className={`text-[11px] leading-tight mt-0.5 tabular-nums whitespace-nowrap truncate ${
                        isActive ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {getStepHint(step.id)}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
};

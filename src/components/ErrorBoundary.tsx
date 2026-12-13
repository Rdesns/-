import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'حدث خطأ غير متوقع في التطبيق.',
    };
  }

  override render() {
    if (this.state.hasError) {
      let friendlyText = 'حدث خطأ أثناء الاتصال بالبيانات. يرجى إعادة المحاولة.';
      if (this.state.message.includes('Missing or insufficient permissions')) {
        friendlyText = 'عذراً، لا تملك صلاحية الوصول لهذه العملية. تأكد من تسجيل الدخول بحسابك المفعل.';
      } else if (this.state.message.includes('Quota exceeded')) {
        friendlyText = 'تم الوصول للحد اليومي المجاني لقاعدة البيانات، سيتم إعادة التعيين تلقائياً في اليوم التالي.';
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400">
              <AlertTriangle className="h-7 w-7" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">تنبيه النظام</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {friendlyText}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-4 w-4" />
              إعادة تحميل المنصة
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

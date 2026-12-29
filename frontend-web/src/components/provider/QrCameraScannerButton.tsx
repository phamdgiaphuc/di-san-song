import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff } from 'lucide-react';

export function QrCameraScannerButton({
  onDetected,
  onCameraUnavailable,
}: {
  onDetected: (code: string) => void;
  onCameraUnavailable?: () => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [camMessage, setCamMessage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeRef = useRef(false);
  const mountedRef = useRef(true);

  const stopCamera = () => {
    activeRef.current = false;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (mountedRef.current) {
      setScanning(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeRef.current = false;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const startScan = async () => {
    setCamMessage(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      onCameraUnavailable?.();
      setCamMessage(
        'Thiết bị hiện tại chưa hỗ trợ truy cập camera. Bạn có thể nhập mã đơn DSS-XXXXXX vào ô bên dưới hoặc điểm danh nhanh theo ca học (khi suất đang trong thời gian hoạt động).'
      );
      return;
    }
    activeRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      if (!mountedRef.current || !activeRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      setScanning(true);
      requestAnimationFrame(() => {
        if (videoRef.current && streamRef.current === stream) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
      });

      const DetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;

      if (!DetectorCtor) {
        onCameraUnavailable?.();
        setCamMessage(
          'Trình duyệt chưa hỗ trợ giải mã QR tự động. Bạn có thể nhập mã đơn DSS-XXXXXX trên màn hình khách vào ô bên dưới để check-in.'
        );
        stopCamera();
        return;
      }

      const detector = new DetectorCtor({ formats: ['qr_code'] });
      const tick = async () => {
        if (!mountedRef.current || !activeRef.current || !streamRef.current || !videoRef.current) {
          return;
        }
        try {
          const codes = await detector.detect(videoRef.current);
          const found = codes[0]?.rawValue?.trim();
          if (found && activeRef.current) {
            onDetected(found);
            stopCamera();
            return;
          }
        } catch {
          // ignore frame detection error
        }
        if (mountedRef.current && activeRef.current && streamRef.current) {
          timerRef.current = window.setTimeout(tick, 450);
        }
      };
      timerRef.current = window.setTimeout(tick, 500);
    } catch {
      activeRef.current = false;
      onCameraUnavailable?.();
      if (mountedRef.current) {
        setCamMessage(
          'Không tìm thấy camera hoặc chưa cấp quyền. Bạn có thể nhập mã đơn DSS-XXXXXX vào ô bên dưới hoặc điểm danh nhanh theo ca học (khi suất đang trong thời gian hoạt động).'
        );
      }
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {!scanning ? (
          <button
            type="button"
            onClick={startScan}
            className="inline-flex items-center gap-2 px-4 min-h-10 py-2 rounded-xl border border-border bg-canvas hover:border-accent text-xs font-semibold text-ink transition-colors cursor-pointer"
          >
            <Camera className="w-4 h-4 text-accent" />
            <span>Bật Camera quét vé QR khách hàng</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopCamera}
            className="inline-flex items-center gap-2 px-4 min-h-10 py-2 rounded-xl border border-danger-border bg-danger-soft text-xs font-semibold text-danger cursor-pointer"
          >
            <CameraOff className="w-4 h-4" />
            <span>Tắt Camera</span>
          </button>
        )}
      </div>

      {scanning && (
        <div className="relative rounded-2xl overflow-hidden border-2 border-accent bg-sidebar max-w-sm shadow-[var(--shadow-card)]">
          <video
            ref={videoRef}
            muted
            playsInline
            className="w-full aspect-video object-cover"
          />
          <div className="absolute inset-4 border border-dashed border-gold-bright/80 rounded-xl pointer-events-none" />
        </div>
      )}

      {camMessage && (
        <p className="text-xs text-ink-muted bg-canvas border border-border-warm px-3.5 py-2.5 rounded-xl">
          {camMessage}
        </p>
      )}
    </div>
  );
}

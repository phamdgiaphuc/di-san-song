import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';

export function QrCameraScannerButton({
  onDetected,
}: {
  onDetected: (code: string) => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [camMessage, setCamMessage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startScan = async () => {
    setCamMessage(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCamMessage(
        'Thiết bị hiện tại chưa hỗ trợ truy cập camera. Vui lòng nhập mã DSS-XXXX hoặc chọn khách trong danh sách bên dưới.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setScanning(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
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
        setCamMessage(
          'Camera đã bật. Trình duyệt chưa hỗ trợ giải mã QR tự động, hãy đối chiếu mã DSS-XXXX trên màn hình khách.'
        );
        return;
      }

      const detector = new DetectorCtor({ formats: ['qr_code'] });
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const found = codes[0]?.rawValue?.trim();
          if (found) {
            onDetected(found);
            stopCamera();
            return;
          }
        } catch {
          // ignore frame detection error
        }
        if (streamRef.current) {
          setTimeout(tick, 450);
        }
      };
      setTimeout(tick, 500);
    } catch {
      setCamMessage(
        'Không tìm thấy camera hoặc chưa cấp quyền. Bạn có thể điểm danh nhanh theo phiên hoặc nhập mã DSS-XXXX.'
      );
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {!scanning ? (
          <button
            type="button"
            onClick={startScan}
            className="inline-flex items-center gap-1.5 px-3 min-h-11 py-1.5 rounded-lg border border-border bg-canvas hover:border-accent text-xs font-medium text-ink cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-accent" />
            <span>Mở camera quét QR</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopCamera}
            className="inline-flex items-center gap-1.5 px-3 min-h-11 py-1.5 rounded-lg border border-danger-strong/40 bg-danger-soft text-xs font-medium text-danger-strong cursor-pointer"
          >
            <span>Tắt camera</span>
          </button>
        )}
      </div>

      {scanning && (
        <div className="rounded-xl overflow-hidden border border-border-warm bg-[#1C1611] max-w-xs">
          <video
            ref={videoRef}
            muted
            playsInline
            className="w-full aspect-video object-cover"
          />
        </div>
      )}

      {camMessage && (
        <p className="text-xs text-ink-muted bg-canvas border border-border-warm px-3 py-2 rounded-lg">
          {camMessage}
        </p>
      )}
    </div>
  );
}


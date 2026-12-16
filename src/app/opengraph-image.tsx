import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

// Latin text only: Satori does not shape Bangla ligatures reliably.
export const alt = "Aparajeyo Bangla: Bangladesh's 64-district civic information map";
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  const logo = `data:image/png;base64,${readFileSync(join(process.cwd(), 'src/app/icon.png'), 'base64')}`;
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#141514',
          color: '#ffffff',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} width={200} height={200} alt="" style={{ borderRadius: 32 }} />
        <div style={{ fontSize: 84, marginTop: 40 }}>Aparajeyo Bangla</div>
        <div style={{ fontSize: 36, marginTop: 20, color: '#a3a3a3' }}>
          Bangladesh 64-district civic information map
        </div>
        <div style={{ fontSize: 30, marginTop: 16, color: '#34d399' }}>News · Weather · Alerts · Food</div>
      </div>
    ),
    size,
  );
}

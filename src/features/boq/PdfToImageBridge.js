import React, { useRef, useEffect, useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import * as FileSystem from 'expo-file-system/legacy';

const RENDER_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
</head>
<body style="margin:0;background:#fff;">
  <canvas id="c"></canvas>
  <script>
    window.renderCadPdf = async function(base64, longSide, crop) {
      try {
        var bin = atob(base64);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var doc = await pdfjsLib.getDocument({ data: bytes, disableWorker: true }).promise;
        var page = await doc.getPage(1);
        var base = page.getViewport({ scale: 1 });
        var scale = (longSide || 2400) / Math.max(base.width, base.height);
        var vp = page.getViewport({ scale: scale });
        var canvas = document.getElementById('c');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        var outCanvas = canvas;
        if (crop && typeof crop.x0 === 'number' && typeof crop.x1 === 'number' && crop.x1 > crop.x0 && crop.y1 > crop.y0) {
          var sx = crop.x0 * canvas.width;
          var sy = crop.y0 * canvas.height;
          var sw = Math.max(1, Math.round((crop.x1 - crop.x0) * canvas.width));
          var sh = Math.max(1, Math.round((crop.y1 - crop.y0) * canvas.height));
          outCanvas = document.createElement('canvas');
          outCanvas.width = sw;
          outCanvas.height = sh;
          var octx = outCanvas.getContext('2d');
          octx.fillStyle = '#ffffff';
          octx.fillRect(0, 0, sw, sh);
          octx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
        }
        var dataUrl = outCanvas.toDataURL('image/png');
        var b64 = dataUrl.split(',')[1];
        window.ReactNativeWebView.postMessage(JSON.stringify({
          ok: true,
          width: outCanvas.width,
          height: outCanvas.height,
          base64: b64
        }));
      } catch (err) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          ok: false,
          error: (err && err.message) ? err.message : 'PDF render failed'
        }));
      }
    };

    window.addEventListener('load', function() {
      if (typeof pdfjsLib === 'undefined') {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          ok: false,
          error: 'PDF renderer failed to load.'
        }));
      } else {
        window.ReactNativeWebView.postMessage(JSON.stringify({ ready: true }));
      }
    });
  </script>
</body>
</html>`;

/**
 * Invisible 1x1 headless PDF.js rasterizer for Mobile.
 * Renders the server's redrawn CAD PDF (base64, with removed pieces erased)
 * into a local high-res PNG file so ExpoImage displays it at native 60fps.
 */
export default function PdfToImageBridge({ pdfBase64, crop = null, cacheKey = 'cad', onRendered, onError }) {
  const webRef = useRef(null);
  const readyRef = useRef(false);
  const lastRenderedRef = useRef(null);

  const triggerRender = useCallback(() => {
    if (!readyRef.current || !pdfBase64 || !webRef.current) return;
    const renderKey = `${cacheKey}_${pdfBase64.length}_${pdfBase64.slice(-64)}_${crop ? JSON.stringify(crop) : ''}`;
    if (lastRenderedRef.current === renderKey) return;
    lastRenderedRef.current = renderKey;
    const js = `window.renderCadPdf(${JSON.stringify(pdfBase64)}, 2400, ${JSON.stringify(crop || null)}); true;`;
    webRef.current.injectJavaScript(js);
  }, [pdfBase64, crop, cacheKey]);

  useEffect(() => {
    triggerRender();
  }, [triggerRender]);

  const handleMessage = useCallback(
    async (event) => {
      try {
        const msg = JSON.parse(event?.nativeEvent?.data || '{}');
        if (msg.ready) {
          readyRef.current = true;
          triggerRender();
          return;
        }
        if (msg.ok && msg.base64) {
          const safeKey = String(cacheKey).replace(/[^a-zA-Z0-9_-]/g, '_');
          const fileUri = `${FileSystem.cacheDirectory}cad_plan_${safeKey}_${Date.now()}.png`;
          await FileSystem.writeAsStringAsync(fileUri, msg.base64, {
            encoding: FileSystem.EncodingType.Base64,
          });
          onRendered?.({ uri: fileUri, width: msg.width, height: msg.height });
        } else if (msg.ok === false) {
          onError?.(msg.error || 'Could not render CAD plan');
        }
      } catch (err) {
        onError?.(err?.message || 'Could not save rendered CAD image');
      }
    },
    [cacheKey, onRendered, onError, triggerRender]
  );

  if (!pdfBase64) return null;

  return (
    <View style={styles.hidden} pointerEvents="none">
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={{ html: RENDER_HTML }}
        javaScriptEnabled
        onMessage={handleMessage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    left: -10,
    top: -10,
  },
});

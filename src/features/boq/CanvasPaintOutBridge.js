import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

// Module-level bridge so layoutReportHelper.js can paint whiteout strokes
// onto floor plan PNGs on-device (1:1 with Web drawnPage.js paintOut), zero backend changes.
const launchers = [];

export function paintOutImageBase64(base64Png, gone = []) {
  if (!base64Png || !Array.isArray(gone) || gone.length === 0) {
    return Promise.resolve(base64Png);
  }
  const launcher = launchers[launchers.length - 1];
  if (!launcher) {
    return Promise.resolve(base64Png);
  }
  return launcher(base64Png, gone);
}

function buildHtml(base64Png, gone) {
  const goneJson = JSON.stringify(gone);
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;background:#fff;">
<script>
(function() {
  try {
    var gone = ${goneJson};
    var img = new Image();
    img.onload = function() {
      try {
        var c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        var ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        ctx.strokeStyle = '#ffffff';
        ctx.lineCap = 'round';
        ctx.lineWidth = c.width / 480;
        for (var g = 0; g < gone.length; g++) {
          var n = gone[g];
          if (!Array.isArray(n) || n.length < 4) continue;
          ctx.beginPath();
          for (var i = 0; i + 3 < n.length; i += 4) {
            ctx.moveTo((n[i] * c.width) / 1000, (n[i + 1] * c.height) / 1000);
            ctx.lineTo((n[i + 2] * c.width) / 1000, (n[i + 3] * c.height) / 1000);
          }
          ctx.stroke();
        }
        var out = c.toDataURL('image/png').split(',')[1] || '';
        window.ReactNativeWebView.postMessage(JSON.stringify({ ok: true, base64: out }));
      } catch (err) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ ok: false, error: String(err) }));
      }
    };
    img.onerror = function() {
      window.ReactNativeWebView.postMessage(JSON.stringify({ ok: false, error: 'Image load failed' }));
    };
    img.src = 'data:image/png;base64,${base64Png}';
  } catch (e) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ ok: false, error: String(e) }));
  }
})();
</script>
</body>
</html>`;
}

/**
 * Hidden 1x1 WebView canvas worker mounted in BOQ screens.
 * Runs Web's exact paintOut(bitmap, gone) algorithm on-device when exporting PDF.
 */
export default function CanvasPaintOutBridge() {
  const [task, setTask] = useState(null); // { id, html, resolve }

  useEffect(() => {
    const launcher = (base64Png, gone) =>
      new Promise((resolve) => {
        const id = Date.now() + Math.random();
        const timer = setTimeout(() => {
          setTask((cur) => (cur && cur.id === id ? null : cur));
          resolve(base64Png);
        }, 15000);

        setTask({
          id,
          html: buildHtml(base64Png, gone),
          fallback: base64Png,
          done: (resultB64) => {
            clearTimeout(timer);
            setTask((cur) => (cur && cur.id === id ? null : cur));
            resolve(resultB64 || base64Png);
          },
        });
      });

    launchers.push(launcher);
    return () => {
      const idx = launchers.indexOf(launcher);
      if (idx !== -1) launchers.splice(idx, 1);
    };
  }, []);

  if (!task) return null;

  return (
    <View style={styles.hidden} pointerEvents="none">
      <WebView
        key={String(task.id)}
        originWhitelist={['*']}
        source={{ html: task.html }}
        javaScriptEnabled
        onMessage={(e) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data);
            task.done(msg?.ok && msg?.base64 ? msg.base64 : task.fallback);
          } catch {
            task.done(task.fallback);
          }
        }}
        onError={() => task.done(task.fallback)}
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
    left: -9999,
    top: -9999,
  },
});

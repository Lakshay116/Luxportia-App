import { Image as RNImage } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { layoutPlanService } from '../../api/layoutPlanService';
import { resolveMediaUrl } from '../../api/apiClient';
import { buildLayoutReportPayload } from './workspaceUtils';
import { buildPlanKpis, reqTotalsOf } from './matchUtils';
import { paintOutImageBase64 } from './CanvasPaintOutBridge';

const getImageNaturalSize = (uri) =>
  new Promise((resolve) => {
    RNImage.getSize(
      uri,
      (w, h) => resolve({ w, h }),
      () => resolve({ w: 1600, h: 1130 })
    );
  });

/**
 * Shared 1:1 Web Layout Report PDF generator & downloader for Mobile.
 * Used by BOTH Screen 2 (BOQPlanMatchScreen -> Export PDF) and Screen 3 (BOQWorkspaceScreen -> Download icon).
 */
export async function downloadLayoutReportForPlan({
  planId,
  plan = {},
  kpis = null,
  reqData = null,
  boardData = null,
  matchData = null,
  cadPiecesBySheet = {},
  cadGoneBySheet = {},
}) {
  const [freshReq, freshBoard] = await Promise.all([
    reqData ? Promise.resolve(reqData) : layoutPlanService.getRequirements(planId),
    layoutPlanService.getBoard(planId).catch(() => boardData),
  ]);
  const allGroups = freshReq?.Groups || [];
  const finalizedPieces = (freshBoard?.Pieces || []).filter((p) => p.Finalized);

  // PR #45: include all sheets (also pages where all items are still to buy)
  const wantedSheets = freshBoard?.Sheets || [];
  if (!wantedSheets.length) {
    throw new Error('No floor plan pages available to export.');
  }

  // 1. CAD pieces & whiteout removal lines (gone) per sheet (1:1 with Web makeReport.js)
  const cadMapForReport = { ...cadPiecesBySheet };
  const goneMapForReport = { ...cadGoneBySheet };
  if (freshBoard?.HasCad) {
    await Promise.all(
      wantedSheets.map(async (s) => {
        if (cadMapForReport[s.SheetId] && Array.isArray(goneMapForReport[s.SheetId])) return;
        try {
          const r = await layoutPlanService.boardCadPieces(s.SheetId);
          if (r?.ok || r?.pieces) {
            cadMapForReport[s.SheetId] = r.pieces || [];
            goneMapForReport[s.SheetId] = Array.isArray(r.gone) ? r.gone : [];
          }
        } catch {
          // Ignore if CAD unavailable
        }
      })
    );
  }

  // 2. Floor plan images (paint white over removed architect lines on-device, 1:1 with Web paintOut)
  const pictures = {};
  for (const s of wantedSheets) {
    const imgUrl = resolveMediaUrl(s.ImageUrl);
    if (!imgUrl) continue;
    const tmpFile = `${FileSystem.cacheDirectory}rpt_sheet_${s.SheetId}_${Date.now()}.png`;
    const dl = await FileSystem.downloadAsync(imgUrl, tmpFile);
    const [rawB64, dims] = await Promise.all([
      FileSystem.readAsStringAsync(dl.uri, { encoding: FileSystem.EncodingType.Base64 }),
      getImageNaturalSize(dl.uri),
    ]);
    const goneLines = goneMapForReport[s.SheetId] || [];
    const finalB64 = goneLines.length > 0 ? await paintOutImageBase64(rawB64, goneLines) : rawB64;
    pictures[s.SheetId] = { image: finalB64, w: dims.w, h: dims.h };
  }

  // 3. Unique finalized item thumbnails as base64
  const uniquePhotoUrls = [...new Set(finalizedPieces.map((p) => p.PhotoUrl).filter(Boolean))];
  const photoBase64ByUrl = {};
  await Promise.all(
    uniquePhotoUrls.map(async (rawUrl, idx) => {
      try {
        const fullUrl = resolveMediaUrl(rawUrl);
        if (!fullUrl) return;
        const tmp = `${FileSystem.cacheDirectory}rpt_photo_${idx}_${Date.now()}.jpg`;
        const dl = await FileSystem.downloadAsync(fullUrl, tmp);
        if (dl.status >= 200 && dl.status < 300) {
          photoBase64ByUrl[rawUrl] = await FileSystem.readAsStringAsync(dl.uri, {
            encoding: FileSystem.EncodingType.Base64,
          });
        }
      } catch {
        // Skip failed thumbnail
      }
    })
  );

  // 4. KPIs summary
  const finalKpis =
    kpis ||
    buildPlanKpis({
      plan,
      totals: reqTotalsOf(allGroups),
      extraPieces: freshReq?.ExtraPieces || 0,
      furnitureTotal: matchData?.Totals?.FurnitureTotal ?? null,
    });

  const { payload } = buildLayoutReportPayload({
    plan,
    board: freshBoard,
    groups: allGroups,
    pictures,
    cadPiecesBySheet: cadMapForReport,
    photoBase64ByUrl,
    kpis: finalKpis,
  });

  // Include finalized BOQ table rows & thumbnails matching Web makeReport.js 1:1
  try {
    const table = await layoutPlanService.planTable(planId);
    if (table && Array.isArray(table.rows)) {
      const tblUrls = [...new Set(table.rows.map((r) => r.image).filter(Boolean))];
      const tblKeyOf = new Map(tblUrls.map((u, i) => [u, `tbl:${i}`]));
      await Promise.all(
        tblUrls.map(async (rawUrl, idx) => {
          const existing = photoBase64ByUrl[rawUrl];
          if (existing) {
            payload.photos[tblKeyOf.get(rawUrl)] = existing;
            return;
          }
          try {
            const fullUrl = resolveMediaUrl(rawUrl);
            if (!fullUrl) return;
            const tmp = `${FileSystem.cacheDirectory}rpt_tbl_${idx}_${Date.now()}.jpg`;
            const dl = await FileSystem.downloadAsync(fullUrl, tmp);
            if (dl.status >= 200 && dl.status < 300) {
              payload.photos[tblKeyOf.get(rawUrl)] = await FileSystem.readAsStringAsync(dl.uri, {
                encoding: FileSystem.EncodingType.Base64,
              });
            }
          } catch {
            // Skip failed table thumbnail
          }
        })
      );
      payload.table = {
        ...table,
        rows: table.rows.map(({ image, ...cells }) => ({
          ...cells,
          photo: image && payload.photos[tblKeyOf.get(image)] ? tblKeyOf.get(image) : null,
        })),
      };
    }
  } catch {
    // Non-fatal: report still downloads without BOQ summary table if unavailable
  }

  return layoutPlanService.downloadLayoutReportPdf(payload, plan?.ProjectName || 'Layout_Report');
}

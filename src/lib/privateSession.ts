import { clearCache } from "@/lib/cache";
import { clearAnalysisPermissions } from "./analysisPermission";
import { queryClient } from "@/lib/queryClient";
import { resetScanPhotoUrlCache } from "@/lib/storage/photoUrlCache";

export function clearPrivateSessionCaches() {
  clearAnalysisPermissions();
  resetScanPhotoUrlCache();
  clearCache();
  queryClient.clear();
}

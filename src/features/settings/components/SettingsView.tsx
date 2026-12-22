import { SectionHeader } from "../../../components/common/SectionHeader";
import { AboutPanel } from "./AboutPanel";
import { CachePanel } from "./CachePanel";
import { SourceManager } from "./SourceManager";

export function SettingsView() {
  return (
    <section className="h-full overflow-y-auto px-6 pb-28 pt-20 md:px-12">
      <div className="mx-auto max-w-4xl">
        <SectionHeader
          eyebrow="Settings"
          title="音源插件"
          description="所有音源均以本地脚本插件运行。无账号体系、无云端同步。"
        />
        <SourceManager />
        <CachePanel />
        <AboutPanel />
      </div>
    </section>
  );
}

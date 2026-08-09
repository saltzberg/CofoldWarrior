import type { PluginUIContext } from "molstar/lib/mol-plugin-ui/context";
import { PluginConfig } from "molstar/lib/mol-plugin/config";
import {
  presetStaticComponent,
  StructureRepresentationPresetProvider,
} from "molstar/lib/mol-plugin-state/builder/structure/representation-preset";
import { StateObjectRef } from "molstar/lib/mol-state";

export const CofoldCartoonTubePreset = StructureRepresentationPresetProvider({
  id: "preset-structure-representation-cofold-cartoon-tube",
  display: {
    name: "Cofold",
    description: "Protein cartoon and ligand tubes.",
  },
  params: () => StructureRepresentationPresetProvider.CommonParams,
  async apply(ref, params, plugin) {
    const structureCell = StateObjectRef.resolveAndCheck(plugin.state.data, ref);
    if (!structureCell?.obj) return {};

    const components = {
      polymer: await presetStaticComponent(plugin, structureCell, "polymer"),
      ligand: await presetStaticComponent(plugin, structureCell, "ligand"),
    };
    const structure = structureCell.obj.data;
    const { update, builder, typeParams, color, globalColorParams } =
      StructureRepresentationPresetProvider.reprBuilder(
        plugin,
        params,
        structure,
      );
    const representations = {
      polymer: builder.buildRepresentation(
        update,
        components.polymer,
        {
          type: "cartoon",
          typeParams,
          color,
          colorParams: globalColorParams,
        },
        { tag: "polymer" },
      ),
      ligand: builder.buildRepresentation(
        update,
        components.ligand,
        {
          type: "ball-and-stick",
          typeParams: {
            ...typeParams,
            sizeFactor: 0.22,
            sizeAspectRatio: 1,
            visuals: ["intra-bond"],
          },
          color: "element-symbol",
        },
        { tag: "ligand-tube" },
      ),
    };
    await update.commit({ revertOnError: false });
    return { components, representations };
  },
});

export function configureCofoldViewer(plugin: PluginUIContext): void {
  plugin.builders.structure.representation.registerPreset(
    CofoldCartoonTubePreset,
  );
  plugin.config.set(
    PluginConfig.Structure.DefaultRepresentationPreset,
    CofoldCartoonTubePreset.id,
  );
}

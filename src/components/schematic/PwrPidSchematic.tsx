import { type JSX } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import { solverControls } from '../../engine/topologyEvaluator';
import { ReactorVesselSvg } from './ReactorVesselSvg';
import { PressurizerSvg } from './PressurizerSvg';
import { PrimaryPumpSvg } from './PrimaryPumpSvg';
import { SteamGeneratorSvg } from './SteamGeneratorSvg';
import { TurbineGeneratorSvg } from './TurbineGeneratorSvg';
import { CondenserSvg } from './CondenserSvg';
import { FeedwaterPumpSvg } from './FeedwaterPumpSvg';
import { PowerGridSvg } from './PowerGridSvg';

interface PwrPidSchematicProps {
  snapshot: AppSnapshot;
}

export function PwrPidSchematic({ snapshot }: PwrPidSchematicProps): JSX.Element {
  const { telemetry, userControls, topology, placed } = snapshot;
  const controls = solverControls(topology, userControls);

  const rodInsertion = userControls.scram ? 1 : controls.rodInsertion;
  const pumpActive = !userControls.pumpFailed && controls.pumpFlowMultiplier > 0;
  const heatSinkActive = !userControls.heatSinkDisconnected;
  const thermalMw = telemetry.thermalPowerW / 1e6;
  const heatTransferNorm = Math.max(0, Math.min(1, thermalMw / 3200));
  const turbineSpinning = topology.gridConnected && thermalMw > 50;
  const outputMw = turbineSpinning ? thermalMw * 0.33 : 0;
  const rpm = turbineSpinning ? Math.min(3600, 1800 + (outputMw / 1000) * 1800) : 0;
  const primaryPressureBar = Math.max(80, Math.min(175, 155 + (telemetry.coolantTempC - 315) * 0.4));
  const heaterActive = primaryPressureBar < 154;
  const sgWaterLevel = pumpActive ? 0.65 : 0.35;
  const condenserHeatLoad = Math.max(0, Math.min(1, (telemetry.coolantTempC - 280) / 120));

  const selectKind = (kind: string): void => {
    const match = placed.find((b) => b.kind === kind);
    if (match) appStore.selectBlock(match.id);
  };

  return (
    <g className="pwr-pid-schematic">
      {/* Primary Loop Pipes */}
      {/* Hot leg: ReactorVessel (160, 160) -> SteamGenerator (400, 160) */}
      <path
        d="M 166 162 H 374"
        fill="none"
        stroke="var(--kind-reactor-core)"
        strokeWidth={2}
        className={pumpActive ? 'schematic-pipe-flow' : undefined}
      />
      {/* Pressurizer surge branch */}
      <path
        d="M 240 162 V 112"
        fill="none"
        stroke="var(--kind-reactor-core)"
        strokeWidth={2}
      />
      {/* Primary return: SteamGenerator -> PrimaryPump -> ReactorVessel */}
      <path
        d="M 380 220 V 330 H 294"
        fill="none"
        stroke="var(--medium-coolant)"
        strokeWidth={2}
        className={pumpActive ? 'schematic-pipe-flow' : undefined}
      />
      <path
        d="M 194 330 H 120 V 210"
        fill="none"
        stroke="var(--medium-coolant)"
        strokeWidth={2}
        className={pumpActive ? 'schematic-pipe-flow' : undefined}
      />

      {/* Secondary / Tertiary Loop Pipes */}
      {/* Steam: SteamGenerator top (420, 110) -> TurbineGenerator (600, 160) */}
      <path
        d="M 420 112 V 80 H 560 V 156 H 576"
        fill="none"
        stroke="var(--kind-turbine-generator)"
        strokeWidth={2}
        className={turbineSpinning ? 'schematic-pipe-flow' : undefined}
      />
      {/* Exhaust steam: TurbineGenerator -> Condenser */}
      <path
        d="M 620 200 V 280"
        fill="none"
        stroke="var(--kind-turbine-generator)"
        strokeWidth={2}
        className={turbineSpinning ? 'schematic-pipe-flow' : undefined}
      />
      {/* Condensate: Condenser -> FeedwaterPump -> SteamGenerator */}
      <path
        d="M 576 330 H 534"
        fill="none"
        stroke="var(--kind-turbine-generator)"
        strokeWidth={2}
        className={pumpActive ? 'schematic-pipe-flow' : undefined}
      />
      <path
        d="M 446 330 H 420 V 220"
        fill="none"
        stroke="var(--kind-turbine-generator)"
        strokeWidth={2}
        className={pumpActive ? 'schematic-pipe-flow' : undefined}
      />
      {/* Electrical bus: TurbineGenerator -> PowerGrid */}
      <path
        d="M 684 160 H 780"
        fill="none"
        stroke={topology.gridConnected ? 'var(--kind-power-grid)' : 'var(--kind-inactive)'}
        strokeWidth={2}
        className={turbineSpinning ? 'schematic-pipe-flow' : undefined}
      />

      {/* 1. Reactor Vessel */}
      <g className="pid-node" transform="translate(60, 100)" onPointerDown={() => selectKind('reactor-core')}>
        <ReactorVesselSvg temperature={telemetry.fuelTempC} rodInsertion={rodInsertion} />
        <text x={60} y={132} className="pid-node__label">REACTOR VESSEL</text>
        <text x={60} y={146} className="pid-node__readout">{telemetry.fuelTempC.toFixed(1)} °C · {Math.round(rodInsertion * 100)}% ROD</text>
      </g>

      {/* 2. Pressurizer */}
      <g className="pid-node" transform="translate(180, 10)" onPointerDown={() => selectKind('reactor-core')}>
        <PressurizerSvg pressure={primaryPressureBar} heaterActive={heaterActive} />
        <text x={60} y={132} className="pid-node__label">PRESSURIZER</text>
        <text x={60} y={146} className="pid-node__readout">{primaryPressureBar.toFixed(1)} bar</text>
      </g>

      {/* 3. Primary Pump */}
      <g className="pid-node" transform="translate(184, 270)" onPointerDown={() => selectKind('coolant-pump')}>
        <PrimaryPumpSvg isActive={pumpActive} flowRate={controls.pumpFlowMultiplier} />
        <text x={60} y={132} className="pid-node__label">PRIMARY PUMP</text>
        <text x={60} y={146} className="pid-node__readout">{pumpActive ? `${Math.round(controls.pumpFlowMultiplier * 100)}% FLOW` : 'TRIPPED'}</text>
      </g>

      {/* 4. Steam Generator */}
      <g className="pid-node" transform="translate(360, 100)" onPointerDown={() => selectKind('heat-sink')}>
        <SteamGeneratorSvg heatTransfer={heatTransferNorm} waterLevel={sgWaterLevel} />
        <text x={60} y={132} className="pid-node__label">STEAM GENERATOR</text>
        <text x={60} y={146} className="pid-node__readout">{thermalMw.toFixed(0)} MWth</text>
      </g>

      {/* 5. Turbine-Generator */}
      <g className="pid-node" transform="translate(560, 100)" onPointerDown={() => selectKind('power-grid')}>
        <TurbineGeneratorSvg rpm={rpm} outputMw={outputMw} isSpinning={turbineSpinning} />
        <text x={60} y={132} className="pid-node__label">TURBINE-GEN</text>
        <text x={60} y={146} className="pid-node__readout">{Math.round(rpm)} RPM · {outputMw.toFixed(0)} MWe</text>
      </g>

      {/* 6. Condenser */}
      <g className="pid-node" transform="translate(560, 270)" onPointerDown={() => selectKind('heat-sink')}>
        <CondenserSvg heatLoad={condenserHeatLoad} coolingActive={heatSinkActive} />
        <text x={60} y={132} className="pid-node__label">CONDENSER</text>
        <text x={60} y={146} className="pid-node__readout">{heatSinkActive ? `${telemetry.coolantTempC.toFixed(1)} °C` : 'ISOLATED'}</text>
      </g>

      {/* 7. Feedwater Pump */}
      <g className="pid-node" transform="translate(430, 270)" onPointerDown={() => selectKind('coolant-pump')}>
        <FeedwaterPumpSvg isActive={pumpActive} flowRate={controls.pumpFlowMultiplier} />
        <text x={60} y={132} className="pid-node__label">FEEDWATER PUMP</text>
        <text x={60} y={146} className="pid-node__readout">{pumpActive ? 'ACTIVE' : 'OFF'}</text>
      </g>

      {/* 8. Power Grid */}
      <g className="pid-node" transform="translate(760, 100)" onPointerDown={() => selectKind('power-grid')}>
        <PowerGridSvg gridConnected={topology.gridConnected} loadMw={outputMw} />
        <text x={60} y={132} className="pid-node__label">POWER GRID</text>
        <text x={60} y={146} className="pid-node__readout">{topology.gridConnected ? `${outputMw.toFixed(0)} MW` : 'DISCONNECTED'}</text>
      </g>
    </g>
  );
}

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  Background, BackgroundVariant, Controls, MarkerType, ReactFlow,
  useReactFlow, type Edge, type Node,
} from '@xyflow/react';
import { TopologyNode, type TopologyNodeData } from './TopologyNode';
import type { DiscoveredDataCenterNode, DiscoveredDnsTarget, SiteMonitor, TopologySnapshot } from '../types';

const nodeTypes = { topology: TopologyNode };
const zoneFor = (site: SiteMonitor) => new URL(site.url).hostname.split('.').slice(-2).join('.');

function FitViewOnResize({ containerRef, fitKey }: { containerRef: RefObject<HTMLDivElement | null>; fitKey: string }) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let frame = 0;
    const refit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => void fitView({ padding: 0.1, duration: 220 }));
    };
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', refit);
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('resize', refit);
      };
    }
    const observer = new ResizeObserver(refit);
    observer.observe(container);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [containerRef, fitKey, fitView]);

  return null;
}

function targetsFor(site: SiteMonitor): Array<DiscoveredDnsTarget | DiscoveredDataCenterNode> {
  if (site.monitorType === 'datacenter') {
    const nodes = site.dataCenterNodes?.filter((node) => node.dataCenter);
    return nodes?.length
      ? [...nodes].sort((a, b) => Number(b.active) - Number(a.active))
      : [{ target: 'No identificado', active: true, firstSeen: site.checkedAt ?? '', lastSeen: site.checkedAt ?? '', recordType: 'DATA CENTER' }];
  }
  if (site.dnsTargets?.length) return [...site.dnsTargets].sort((a, b) => Number(b.active) - Number(a.active));
  if (!site.dnsTarget) return [];
  return [{ target: site.dnsTarget, active: true, firstSeen: site.checkedAt ?? '', lastSeen: site.checkedAt ?? '', source: site.dnsTargetSource, recordType: site.recordType, cloud: site.cloud }];
}

export function Topology({ snapshot }: { snapshot: TopologySnapshot }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { nodes, edges } = useMemo(() => {
    const nodes: Node<TopologyNodeData>[] = [];
    const edges: Edge[] = [];
    const zones = new Map<string, SiteMonitor[]>();
    for (const site of snapshot.sites) {
      const zone = zoneFor(site);
      zones.set(zone, [...(zones.get(zone) ?? []), site]);
    }

    let cursorY = 30;
    const zoneCenters: number[] = [];
    for (const [zone, sites] of zones) {
      const siteCenters: number[] = [];
      for (const site of sites) {
        const targets = targetsFor(site);
        const rowHeight = Math.max(116, Math.max(targets.length, 1) * 92);
        const siteY = cursorY + (rowHeight - 96) / 2;
        siteCenters.push(siteY);
        nodes.push({ id: site.id, type: 'topology', position: { x: 650, y: siteY }, data: { kind: 'site', label: site.name, subtitle: new URL(site.url).hostname, status: site.status, site } });
        edges.push({ id: `zone-${zone}-${site.id}`, source: `zone-${zone}`, target: site.id });

        targets.forEach((destination, index) => {
          const historical = !destination.active;
          const cloud = destination.cloud;
          const dataCenter = (destination as DiscoveredDataCenterNode).dataCenter;
          const id = `destination-${site.id}-${destination.target}`;
          nodes.push({
            id, type: 'topology', position: { x: 1050, y: cursorY + index * 92 },
            data: {
              kind: 'cloud', label: site.monitorType === 'datacenter' ? destination.target.toLowerCase() : cloud?.service ?? 'DNS destination', subtitle: '',
              region: dataCenter ? `Nodo ${dataCenter.nodeNumber}` : cloud?.region ?? destination.recordType ?? 'DNS',
              location: dataCenter ? `Data center físico · ${dataCenter.location}` : cloud?.location ?? destination.target,
              countryCode: dataCenter?.countryCode ?? cloud?.countryCode, countryName: dataCenter?.countryName ?? cloud?.countryName,
              historical, status: historical ? 'unknown' : site.status,
            },
          });
          edges.push({
            id: `site-${site.id}-${destination.target}`, source: site.id, target: id,
            animated: destination.active,
            className: destination.active ? 'active-destination-edge' : 'inactive-destination-edge',
            style: { stroke: historical ? '#64748b' : site.status === 'down' ? '#ff8a80' : '#6dd58c', strokeDasharray: '7 6' },
            markerEnd: { type: MarkerType.ArrowClosed, color: historical ? '#64748b' : site.status === 'down' ? '#ff8a80' : '#6dd58c' },
          });
        });
        cursorY += rowHeight;
      }
      const zoneY = siteCenters.reduce((sum, value) => sum + value, 0) / Math.max(siteCenters.length, 1);
      zoneCenters.push(zoneY);
      nodes.push({ id: `zone-${zone}`, type: 'topology', position: { x: 300, y: zoneY }, data: { kind: 'zone', label: zone, subtitle: `${sites.length} DNS registrados`, meta: 'DNS ZONE' } });
      edges.push({ id: `internet-${zone}`, source: 'internet', target: `zone-${zone}` });
      cursorY += 40;
    }

    const internetY = zoneCenters.reduce((sum, value) => sum + value, 0) / Math.max(zoneCenters.length, 1);
    nodes.unshift({ id: 'internet', type: 'topology', position: { x: 20, y: internetY }, data: { kind: 'internet', label: 'Internet', subtitle: 'Public traffic', meta: 'GLOBAL' } });
    return { nodes, edges };
  }, [snapshot]);

  const fitKey = nodes.map(({ id }) => id).join('|');

  return (
    <div ref={containerRef} className="topology-canvas">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.1 }} minZoom={0.35} maxZoom={1.35} nodesDraggable={false} nodesConnectable={false} proOptions={{ hideAttribution: true }}>
        <FitViewOnResize containerRef={containerRef} fitKey={fitKey} />
        <Background variant={BackgroundVariant.Dots} color="#334155" gap={24} size={1.2} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

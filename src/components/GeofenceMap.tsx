/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

interface GeofenceMapProps {
  schoolLat: number;
  schoolLng: number;
  schoolRadius: number;
  userLat?: number;
  userLng?: number;
  userAccuracyM?: number;
  gpsSourceLabel?: string;
  schoolLabel?: string;
  interactivePicker?: boolean;
  onPickSchoolLocation?: (lat: number, lng: number) => void;
}

export default function GeofenceMap({
  schoolLat,
  schoolLng,
  schoolRadius,
  userLat,
  userLng,
  userAccuracyM,
  gpsSourceLabel,
  schoolLabel = 'SD Negeri Tangerang 6',
  interactivePicker = false,
  onPickSchoolLocation
}: GeofenceMapProps) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const interactiveRef = useRef(interactivePicker);
  const onPickRef = useRef(onPickSchoolLocation);
  const hasCenteredRef = useRef(false);

  useEffect(() => {
    interactiveRef.current = interactivePicker;
    onPickRef.current = onPickSchoolLocation;
  }, [interactivePicker, onPickSchoolLocation]);

  useEffect(() => {
    if (!mapRef.current) return;

    if (!mapInstanceRef.current) {
      const initLat = Number.isFinite(schoolLat) ? schoolLat : -6.1783;
      const initLng = Number.isFinite(schoolLng) ? schoolLng : 106.6318;
      const map = L.map(mapRef.current, {
        center: [initLat, initLng],
        zoom: 16,
        zoomControl: true,
        attributionControl: false
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19
      }).addTo(map);

      map.on('click', (e: L.LeafletMouseEvent) => {
        if (!interactiveRef.current || !onPickRef.current) return;
        const lat = Number(e.latlng.lat.toFixed(6));
        const lng = Number(e.latlng.lng.toFixed(6));
        onPickRef.current(lat, lng);
      });

      const layerGroup = L.layerGroup().addTo(map);
      layerGroupRef.current = layerGroup;
      mapInstanceRef.current = map;
    }

    const map = mapInstanceRef.current;
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) return;

    layerGroup.clearLayers();

    const safeLat = Number.isFinite(schoolLat) ? schoolLat : -6.1783;
    const safeLng = Number.isFinite(schoolLng) ? schoolLng : 106.6318;
    const schoolLatLng: [number, number] = [safeLat, safeLng];

    const schoolIcon = L.divIcon({
      className: 'custom-school-marker',
      html: '<div style="background:#145c45; color:white; width:32px; height:32px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-weight:bold; box-shadow:0 4px 10px rgba(0,0,0,0.3); border:2px solid white;">🏫</div>',
      iconSize: [32, 32],
      iconAnchor: [16, 16]
    });

    const marker = L.marker(schoolLatLng, {
      icon: schoolIcon,
      draggable: interactivePicker
    }).addTo(layerGroup);

    const safeLabel = schoolLabel.replace(/[<>&"']/g, '');
    marker.bindPopup(`<b>${safeLabel}</b><br>Titik Pusat Sekolah`);

    if (interactivePicker) {
      marker.on('dragend', () => {
        if (!onPickRef.current) return;
        const pos = marker.getLatLng();
        onPickRef.current(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      });
    }

    L.circle(schoolLatLng, {
      radius: schoolRadius || 200,
      color: '#145c45',
      fillColor: '#145c45',
      fillOpacity: 0.15,
      weight: 2
    }).addTo(layerGroup);

    if (typeof userLat === 'number' && Number.isFinite(userLat) && typeof userLng === 'number' && Number.isFinite(userLng)) {
      const userLatLng: [number, number] = [userLat, userLng];
      const hasAcc = typeof userAccuracyM === 'number' && Number.isFinite(userAccuracyM) && userAccuracyM > 0;
      if (hasAcc && userAccuracyM > 15) {
        L.circle(userLatLng, {
          radius: Math.min(userAccuracyM, 1500),
          color: '#2563eb',
          dashArray: '6, 6',
          fillColor: '#3b82f6',
          fillOpacity: 0.08,
          weight: 1.5
        }).addTo(layerGroup);
      }

      const userIcon = L.divIcon({
        className: 'custom-user-marker',
        html: '<div style="background:#2563eb; color:white; width:28px; height:28px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-weight:bold; box-shadow:0 4px 10px rgba(0,0,0,0.3); border:2px solid white;">📍</div>',
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

      const safeSource = (gpsSourceLabel || 'Posisi Anda saat ini').replace(/[<>&"']/g, '');
      const accLine = hasAcc ? `<br>Akurasi: ±${Math.round(userAccuracyM)} m` : '';
      L.marker(userLatLng, { icon: userIcon })
        .addTo(layerGroup)
        .bindPopup(`<b>${safeSource}</b>${accLine}`);

      L.polyline([schoolLatLng, userLatLng], {
        color: '#2563eb',
        dashArray: '5, 5',
        weight: 3
      }).addTo(layerGroup);

      const zoomLevel = hasAcc && userAccuracyM > 450 ? 15 : hasAcc && userAccuracyM > 220 ? 16 : 17;
      map.setView(userLatLng, zoomLevel);
      hasCenteredRef.current = true;
    } else if (!hasCenteredRef.current) {
      map.setView(schoolLatLng, 16);
      hasCenteredRef.current = true;
    } else {
      map.panTo(schoolLatLng);
    }

    const timerId = window.setTimeout(() => {
      map.invalidateSize();
    }, 200);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [schoolLat, schoolLng, schoolRadius, userLat, userLng, userAccuracyM, gpsSourceLabel, schoolLabel, interactivePicker]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        layerGroupRef.current = null;
        hasCenteredRef.current = false;
      }
    };
  }, []);

  return (
    <div
      className={`w-full h-72 rounded-2xl overflow-hidden border border-gray-200 shadow-inner relative z-10 ${
        interactivePicker ? 'cursor-crosshair' : ''
      }`}
    >
      <div ref={mapRef} className="w-full h-full" />
      {interactivePicker && (
        <div className="pointer-events-none absolute top-2.5 right-2.5 z-[400] px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-semibold shadow">
          Klik peta atau geser pin sekolah untuk ubah koordinat
        </div>
      )}
    </div>
  );
}

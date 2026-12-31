import React from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { AnnualTrendPoint, DailyTrendPoint, UnitStat } from '../types';

interface BaseChartProps {
  darkMode: boolean;
}

export function DailyAttendanceChart({
  data,
  darkMode
}: BaseChartProps & { data: DailyTrendPoint[] }) {
  const axisColor = darkMode ? '#94a3b8' : '#475569';
  const gridColor = darkMode ? '#1e293b' : '#e2e8f0';
  const tooltipBg = darkMode ? '#0f172a' : '#ffffff';
  const tooltipBorder = darkMode ? '#334155' : '#cbd5e1';

  return (
    <div className="w-full h-64" data-testid="daily-attendance-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: axisColor, fontSize: 11 }}
            axisLine={{ stroke: gridColor }}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: axisColor, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: tooltipBg,
              borderColor: tooltipBorder,
              borderRadius: '12px',
              fontSize: '12px',
              color: darkMode ? '#f8fafc' : '#0f172a'
            }}
          />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Bar
            dataKey="tepatWaktu"
            name="Tepat Waktu"
            stackId="hadir"
            fill="#059669"
            radius={[0, 0, 0, 0]}
          />
          <Bar
            dataKey="terlambat"
            name="Terlambat"
            stackId="hadir"
            fill="#d97706"
            radius={[6, 6, 0, 0]}
          />
          <Bar
            dataKey="izin"
            name="Izin / Cuti"
            fill="#0284c7"
            radius={[6, 6, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AnnualTrendChart({
  data,
  darkMode
}: BaseChartProps & { data: AnnualTrendPoint[] }) {
  const axisColor = darkMode ? '#94a3b8' : '#475569';
  const gridColor = darkMode ? '#1e293b' : '#e2e8f0';
  const tooltipBg = darkMode ? '#0f172a' : '#ffffff';
  const tooltipBorder = darkMode ? '#334155' : '#cbd5e1';

  return (
    <div className="w-full h-80" data-testid="annual-trend-chart">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: axisColor, fontSize: 11 }}
            axisLine={{ stroke: gridColor }}
            tickLine={false}
          />
          <YAxis
            yAxisId="left"
            allowDecimals={false}
            tick={{ fill: axisColor, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            yAxisId="right"
            orientation="right"
            domain={[0, 100]}
            unit="%"
            tick={{ fill: axisColor, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: tooltipBg,
              borderColor: tooltipBorder,
              borderRadius: '12px',
              fontSize: '12px',
              color: darkMode ? '#f8fafc' : '#0f172a'
            }}
          />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Area
            yAxisId="left"
            type="monotone"
            dataKey="totalHadir"
            name="Total Hadir"
            fill="#10b981"
            fillOpacity={0.18}
            stroke="#059669"
            strokeWidth={2}
          />
          <Bar
            yAxisId="left"
            dataKey="terlambat"
            name="Terlambat"
            fill="#f59e0b"
            radius={[4, 4, 0, 0]}
            barSize={18}
          />
          <Bar
            yAxisId="left"
            dataKey="izin"
            name="Izin / Cuti"
            fill="#38bdf8"
            radius={[4, 4, 0, 0]}
            barSize={18}
          />
          <Line
            yAxisId="right"
            type="monotone"
            dataKey="tingkatKetepatan"
            name="Ketepatan (%)"
            stroke="#0f766e"
            strokeWidth={2.5}
            dot={{ r: 3.5 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function UnitComparisonChart({
  data,
  darkMode
}: BaseChartProps & { data: UnitStat[] }) {
  const axisColor = darkMode ? '#94a3b8' : '#475569';
  const gridColor = darkMode ? '#1e293b' : '#e2e8f0';
  const tooltipBg = darkMode ? '#0f172a' : '#ffffff';
  const tooltipBorder = darkMode ? '#334155' : '#cbd5e1';

  if (data.length === 0) {
    return (
      <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
        Tambahkan data pegawai aktif untuk melihat grafik perbandingan unit kerja.
      </p>
    );
  }

  return (
    <div className="w-full h-64" data-testid="unit-comparison-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 20, left: 16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
          <XAxis
            type="number"
            domain={[0, 100]}
            unit="%"
            tick={{ fill: axisColor, fontSize: 11 }}
            axisLine={{ stroke: gridColor }}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="unit"
            width={110}
            tick={{ fill: axisColor, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            formatter={(value) => [`${value}%`, 'Tingkat Kehadiran']}
            contentStyle={{
              backgroundColor: tooltipBg,
              borderColor: tooltipBorder,
              borderRadius: '12px',
              fontSize: '12px',
              color: darkMode ? '#f8fafc' : '#0f172a'
            }}
          />
          <Bar dataKey="rate" name="Kehadiran (%)" fill="#059669" radius={[0, 6, 6, 0]} barSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

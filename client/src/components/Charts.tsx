import React from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Tooltip,
  Legend,
  Filler,
  type ChartOptions,
  type ChartData,
} from 'chart.js';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import { useApp } from '../context/AppContext';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Tooltip, Legend, Filler);

function useChartTheme() {
  const { theme } = useApp();
  const dark = theme === 'dark';
  return {
    dark,
    grid: dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(148, 163, 184, 0.18)',
    tick: dark ? '#94a3b8' : '#64748b',
    legend: dark ? '#cbd5e1' : '#475569',
    tooltipBg: dark ? '#0f1e38' : '#ffffff',
    tooltipText: dark ? '#e2e8f0' : '#0f172a',
    tooltipBorder: dark ? '#27406a' : '#e2e8f0',
  };
}

export interface LineSeries {
  label: string;
  data: (number | null)[];
  color: string;
  fill?: boolean;
  yAxisID?: string;
  tension?: number;
}

export function LineChart({
  labels,
  series,
  height = 280,
  yMax,
  yMin = 0,
  yLabel,
  y2Label,
  y2Max,
  showLegend = true,
}: {
  labels: string[];
  series: LineSeries[];
  height?: number;
  yMax?: number;
  yMin?: number;
  yLabel?: string;
  y2Label?: string;
  y2Max?: number;
  showLegend?: boolean;
}) {
  const t = useChartTheme();
  const data: ChartData<'line'> = {
    labels,
    datasets: series.map((s) => ({
      label: s.label,
      data: s.data,
      borderColor: s.color,
      backgroundColor: s.fill ? `${s.color}22` : s.color,
      fill: !!s.fill,
      tension: s.tension ?? 0.35,
      pointRadius: 0,
      pointHoverRadius: 3,
      borderWidth: 2,
      spanGaps: true,
      yAxisID: s.yAxisID || 'y',
    })),
  };
  const options: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: showLegend, labels: { color: t.legend, boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 11 } } },
      tooltip: {
        backgroundColor: t.tooltipBg,
        titleColor: t.tooltipText,
        bodyColor: t.tooltipText,
        borderColor: t.tooltipBorder,
        borderWidth: 1,
        padding: 10,
      },
    },
    scales: {
      x: { grid: { color: t.grid }, ticks: { color: t.tick, maxTicksLimit: 8, font: { size: 11 } } },
      y: { min: yMin, max: yMax, grid: { color: t.grid }, ticks: { color: t.tick, font: { size: 11 } }, title: yLabel ? { display: true, text: yLabel, color: t.tick } : undefined },
      ...(series.some((s) => s.yAxisID === 'y2') ? {
        y2: { position: 'right' as const, min: 0, max: y2Max, grid: { drawOnChartArea: false }, ticks: { color: t.tick, font: { size: 11 } }, title: y2Label ? { display: true, text: y2Label, color: t.tick } : undefined },
      } : {}),
    },
  };
  return <div style={{ height }}><Line data={data} options={options} /></div>;
}

export function BarChart({
  labels,
  values,
  colors,
  height = 260,
  yLabel,
  horizontal = false,
}: {
  labels: string[];
  values: number[];
  colors?: string[] | string;
  height?: number;
  yLabel?: string;
  horizontal?: boolean;
}) {
  const t = useChartTheme();
  const data: ChartData<'bar'> = {
    labels,
    datasets: [
      {
        label: yLabel || 'Value',
        data: values,
        backgroundColor: colors || '#3b82f6',
        borderRadius: 6,
        borderSkipped: false,
      },
    ],
  };
  const options: ChartOptions<'bar'> = {
    indexAxis: horizontal ? 'y' : 'x',
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: { backgroundColor: t.tooltipBg, titleColor: t.tooltipText, bodyColor: t.tooltipText, borderColor: t.tooltipBorder, borderWidth: 1 },
    },
    scales: {
      x: { grid: { color: t.grid, display: !horizontal }, ticks: { color: t.tick, font: { size: 11 } } },
      y: { grid: { color: t.grid, display: horizontal }, ticks: { color: t.tick, font: { size: 11 } }, beginAtZero: true },
    },
  };
  return <div style={{ height }}><Bar data={data} options={options} /></div>;
}

export function DoughnutChart({ labels, values, colors, height = 220, centerText }: { labels: string[]; values: number[]; colors: string[]; height?: number; centerText?: string }) {
  const t = useChartTheme();
  const data: ChartData<'doughnut'> = {
    labels,
    datasets: [{ data: values, backgroundColor: colors, borderWidth: 0, hoverOffset: 4, spacing: 2 }],
  };
  const options: ChartOptions<'doughnut'> = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '72%',
    plugins: { legend: { position: 'bottom', labels: { color: t.legend, boxWidth: 10, usePointStyle: true, font: { size: 11 } } } },
  };
  return (
    <div style={{ height }} className="relative">
      <Doughnut data={data} options={options} />
      {centerText && <div className="absolute inset-0 flex items-center justify-center pointer-events-none pb-6"><span className="text-lg font-bold text-slate-800 dark:text-slate-100">{centerText}</span></div>}
    </div>
  );
}

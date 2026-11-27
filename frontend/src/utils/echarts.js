// ECharts 按需引入：只注册仪表盘实际用到的图表与组件，避免全量包进入构建产物。
// LegendComponent 内部同时安装了 plain 与 scroll 两种图例，无需重复注册 LegendScrollComponent。
import * as echarts from 'echarts/core';
import { LineChart, BarChart } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  AxisPointerComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  AxisPointerComponent,
  CanvasRenderer,
]);

export { echarts };

import { defineStore } from 'pinia';
import {
  DEFAULT_VISIBLE_COLUMNS,
  DEFAULT_COLUMN_WIDTHS,
} from '../constants/torrent';
import { loadJSON, saveJSON } from '../utils/storage';
import { DEFAULT_SETTINGS } from '../constants/config';

export const useUiStore = defineStore('ui', {
  state: () => ({
    sideCollapsed: false,
    detailCollapsed: false,
    sideWidth: loadJSON('torrentSideWidth', DEFAULT_SETTINGS.sideNavWidth),
    detailHeight: loadJSON('torrentDetailHeight', DEFAULT_SETTINGS.detailHeight),
    cardMode: 'normal',
    columnVisibility: loadJSON('torrentTableColumns', DEFAULT_VISIBLE_COLUMNS),
    columnWidths: loadJSON('torrentTableWidths', {}),
    activeFilterPanel: ['client'], // 当前展开的筛选面板
  }),

  actions: {
    toggleSideCollapse() {
      this.sideCollapsed = !this.sideCollapsed;
    },
    setCardMode(mode) {
      this.cardMode = mode;
    },
    setSideWidth(width) {
      this.sideWidth = width;
      saveJSON('torrentSideWidth', width);
    },
    setDetailHeight(height) {
      this.detailHeight = height;
      saveJSON('torrentDetailHeight', height);
    },
    setColumnVisibility(key, value) {
      this.columnVisibility[key] = value;
      saveJSON('torrentTableColumns', this.columnVisibility);
    },
    setColumnWidth(key, width) {
      this.columnWidths[key] = width;
      saveJSON('torrentTableWidths', this.columnWidths);
    },
    resetColumns() {
      this.columnVisibility = { ...DEFAULT_VISIBLE_COLUMNS };
      this.columnWidths = { ...DEFAULT_COLUMN_WIDTHS };
      saveJSON('torrentTableColumns', this.columnVisibility);
      saveJSON('torrentTableWidths', this.columnWidths);
    },
    resetColumnWidths() {
      this.columnWidths = { ...DEFAULT_COLUMN_WIDTHS };
      saveJSON('torrentTableWidths', this.columnWidths);
    },
    toggleDetailCollapse() {
      this.detailCollapsed = !this.detailCollapsed;
    },
    setDetailCollapsed(val) {
      this.detailCollapsed = val;
    },

    // 设置当前展开的筛选面板
    setActiveFilterPanel(panel) {
      this.activeFilterPanel = [panel];
    },

    // 展开侧边栏并定位到指定筛选面板
    openFilterPanel(panel) {
      this.sideCollapsed = false;
      this.activeFilterPanel = [panel];
    },
  },
});
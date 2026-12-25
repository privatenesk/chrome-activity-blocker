(function (root) {
  function svg(width, height, inner) {
    return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img">${inner}</svg>`;
  }

  function stackedBars(rows) {
    const width = 640;
    const height = 180;
    const max = Math.max(1, ...rows.map((row) => row.redirected + row.passed + row.other));
    const gap = 8;
    const barWidth = Math.max(8, (width - gap * rows.length) / rows.length);
    const bars = rows.map((row, index) => {
      const x = index * (barWidth + gap);
      const redirectedH = (row.redirected / max) * 130;
      const passedH = (row.passed / max) * 130;
      const otherH = (row.other / max) * 130;
      const yRedirected = 150 - redirectedH;
      const yPassed = yRedirected - passedH;
      const yOther = yPassed - otherH;
      return `
        <rect x="${x}" y="${yOther}" width="${barWidth}" height="${otherH}" fill="#c4b49a"></rect>
        <rect x="${x}" y="${yPassed}" width="${barWidth}" height="${passedH}" fill="#d7c4a4"></rect>
        <rect x="${x}" y="${yRedirected}" width="${barWidth}" height="${redirectedH}" fill="#0f6e62"></rect>
        <text x="${x + barWidth / 2}" y="170" text-anchor="middle" font-size="10" fill="#6f675c">${row.label}</text>
      `;
    }).join("");
    return svg(width, height, bars);
  }

  function lineChart(values) {
    const width = 640;
    const height = 160;
    const max = Math.max(1, ...values);
    const step = values.length > 1 ? width / (values.length - 1) : width;
    const points = values.map((value, index) => {
      const x = index * step;
      const y = 140 - (value / max) * 120;
      return `${x},${y}`;
    }).join(" ");
    return svg(width, height, `<polyline fill="none" stroke="#0f6e62" stroke-width="3" points="${points}"></polyline>`);
  }

  function heatmap(grid) {
    const cell = 16;
    const labels = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
    const width = 24 * cell + 28;
    const height = 7 * cell + 8;
    const max = Math.max(1, ...grid.flat());
    let inner = "";
    grid.forEach((row, day) => {
      inner += `<text x="0" y="${day * cell + 12}" font-size="10" fill="#6f675c">${labels[day]}</text>`;
      row.forEach((value, hour) => {
        const alpha = value ? 0.18 + (value / max) * 0.82 : 0.06;
        inner += `<rect x="${28 + hour * cell}" y="${day * cell}" width="${cell - 2}" height="${cell - 2}" rx="3" fill="rgba(15,110,98,${alpha})"></rect>`;
      });
    });
    return svg(width, height, inner);
  }

  function ring(ratio) {
    const clamped = Math.max(0, Math.min(1, ratio || 0));
    const circumference = 2 * Math.PI * 42;
    const dash = circumference * clamped;
    return svg(120, 120, `
      <circle cx="60" cy="60" r="42" fill="none" stroke="#e4dccf" stroke-width="10"></circle>
      <circle cx="60" cy="60" r="42" fill="none" stroke="#0f6e62" stroke-width="10"
        stroke-dasharray="${dash} ${circumference}" transform="rotate(-90 60 60)" stroke-linecap="round"></circle>
    `);
  }

  function bars(entries) {
    const width = 640;
    const height = 160;
    const max = Math.max(1, ...entries.map((entry) => entry.value));
    const gap = 10;
    const barWidth = Math.max(18, (width - gap * entries.length) / Math.max(entries.length, 1));
    const inner = entries.map((entry, index) => {
      const h = (entry.value / max) * 110;
      const x = index * (barWidth + gap);
      return `
        <rect x="${x}" y="${130 - h}" width="${barWidth}" height="${h}" fill="#0f6e62"></rect>
        <text x="${x + barWidth / 2}" y="150" text-anchor="middle" font-size="10" fill="#6f675c">${entry.label}</text>
      `;
    }).join("");
    return svg(width, height, inner);
  }

  root.BlockerCharts = { stackedBars, lineChart, heatmap, ring, bars };
})(globalThis);

export function DashboardSkeleton() {
  return (
    <div className="dashboard-skeleton" aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载学习数据</span>
      <div className="kpi-grid">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="card kpi-card skeleton-card">
            <span className="skeleton-line is-short" />
            <span className="skeleton-line is-value" />
            <span className="skeleton-line" />
          </div>
        ))}
      </div>
      <div className="card skeleton-chart">
        <span className="skeleton-line is-short" />
        <div className="skeleton-bars" aria-hidden="true">
          {[52, 74, 38, 88, 64, 46, 78, 58, 92, 42, 70, 55].map(
            (height, index) => (
              <span key={index} style={{ height: `${height}%` }} />
            ),
          )}
        </div>
      </div>
      <div className="card skeleton-heat">
        <span className="skeleton-line is-short" />
        <div className="skeleton-heat-grid" aria-hidden="true">
          {Array.from({ length: 98 }, (_, index) => (
            <span key={index} />
          ))}
        </div>
      </div>
    </div>
  );
}

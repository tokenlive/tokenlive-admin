package monitor

import (
	"context"
	"fmt"
	"math"
	"strconv"
	"sync"
	"time"

	rschema "github.com/tokenlive/tokenlive-admin/internal/mods/resource/schema"
	"github.com/tokenlive/tokenlive-admin/pkg/gatewaycontract"
	"github.com/tokenlive/tokenlive-admin/pkg/metrics"
)

func providerIdentity(p ProviderHealth, key string) string {
	if key == p.ProviderCode && key != "" {
		return "provider_code"
	}
	if key != "" {
		return "provider_name"
	}
	return ""
}

func (a *Reader) providerMemory(p windowPlan, keys []string) (metrics.EndpointMinutePerf, string, Coverage) {
	c := a.memoryCoverage(p)
	if c.Start == nil {
		return metrics.EndpointMinutePerf{}, "", c
	}
	for _, key := range keys {
		value, found := a.memory().LookupProviderMinutePerf(key, c.Start.Unix()/60, c.End.Unix()/60-1)
		if found {
			return value, key, c
		}
	}
	return metrics.EndpointMinutePerf{}, "", c
}

type providerCallSeries struct {
	Metric  MetricObservation[ProviderCalls]
	Minutes []ProviderCalls
}

func (a *Reader) mgetChunked(ctx context.Context, keys []string) ([]interface{}, error) {
	values := make([]interface{}, 0, len(keys))
	for offset := 0; offset < len(keys); offset += 500 {
		batch, err := a.redis.MGet(ctx, keys[offset:min(offset+500, len(keys))]...).Result()
		if err != nil {
			return nil, err
		}
		values = append(values, batch...)
	}
	return values, nil
}

func (a *Reader) readProviderCalls(ctx context.Context, items []ProviderHealth, keys [][]string, p windowPlan) {
	for i, row := range a.providerCallsSeries(ctx, items, keys, p) {
		items[i].Calls = row.Metric
		items[i].SuccessRate = providerRate(row.Metric)
	}
	a.applyDailyProviderCalls(ctx, items, keys, p)
}

func isLiveLocalToday(p windowPlan) bool {
	localObserved := p.Observed.In(time.Local)
	localMidnight := time.Date(localObserved.Year(), localObserved.Month(), localObserved.Day(), 0, 0, 0, 0, time.Local)
	minuteFloor := p.Observed.Add(-providerRedisMaxMinutes * time.Minute).Truncate(time.Minute).Add(time.Minute)
	return p.Start.Equal(localMidnight) && !p.Cutoff.Truncate(time.Minute).Before(p.Observed.Truncate(time.Minute)) && minuteFloor.After(p.Start)
}

// applyDailyProviderCalls upgrades live "today" provider totals using the 48h
// daily Redis counters when the 2h minute-key window does not reach midnight.
func (a *Reader) applyDailyProviderCalls(ctx context.Context, items []ProviderHealth, keys [][]string, p windowPlan) {
	if a.redis == nil || len(items) == 0 || !isLiveLocalToday(p) {
		return
	}
	dateStr := p.Observed.In(time.Local).Format("2006-01-02")
	queryKeys := make([]string, 0, len(items)*2)
	for _, candidates := range keys {
		for _, key := range candidates {
			queryKeys = append(queryKeys,
				gatewaycontract.Keys.Status.DailyProvider(key, dateStr, gatewaycontract.MetricSuccess),
				gatewaycontract.Keys.Status.DailyProvider(key, dateStr, gatewaycontract.MetricFailure),
			)
		}
	}
	if len(queryKeys) == 0 {
		return
	}
	values, err := a.mgetChunked(ctx, queryKeys)
	if err != nil || len(values) != len(queryKeys) {
		return
	}
	fullDay := Coverage{Start: &p.Start, End: &p.End}
	index := 0
	for i := range items {
		selectedKey := ""
		var selectedCalls ProviderCalls
		found, valid := false, true
		for _, key := range keys[i] {
			rawSuccess, rawFailure := values[index], values[index+1]
			index += 2
			if found || (rawSuccess == nil && rawFailure == nil) {
				continue
			}
			found = true
			selectedKey = key
			if rawSuccess != nil {
				count, e := strconv.ParseInt(fmt.Sprint(rawSuccess), 10, 64)
				if e != nil || count < 0 {
					valid = false
				} else {
					selectedCalls.Success = count
				}
			}
			if rawFailure != nil {
				count, e := strconv.ParseInt(fmt.Sprint(rawFailure), 10, 64)
				if e != nil || count < 0 {
					valid = false
				} else {
					selectedCalls.Failure = count
				}
			}
			selectedCalls.Total = selectedCalls.Success + selectedCalls.Failure
		}
		if !found {
			continue
		}
		calls := observation[ProviderCalls](p, "redis", "upstream_call", fullDay, providerIdentity(items[i], selectedKey))
		if !valid {
			items[i].Calls = missingObservation(calls, "error", "invalid_source_value")
			items[i].SuccessRate = providerRate(items[i].Calls)
			continue
		}
		if prev := items[i].Calls.Value; prev != nil && selectedCalls.Total < prev.Total {
			// Preserve higher 2h minute-window count during gateway rollout transition.
			continue
		}
		calls.Value = &selectedCalls
		items[i].Calls = calls
		items[i].SuccessRate = providerRate(calls)
	}
}

// One source and one identity supply every minute and both outcome counters.
// The same observations drive KPI totals and the provider traffic chart.
func (a *Reader) providerCallsSeries(ctx context.Context, items []ProviderHealth, keys [][]string, p windowPlan) []providerCallSeries {
	rows := make([]providerCallSeries, len(items))
	c := sourceCoverage(p, p.Observed.Add(-providerRedisMaxMinutes*time.Minute).Truncate(time.Minute).Add(time.Minute))
	redisFailed := false
	if a.redis != nil && c.Start != nil {
		queryKeys := []string{}
		for _, candidates := range keys {
			for _, key := range candidates {
				for minute := c.Start.Unix() / 60; minute < c.End.Unix()/60; minute++ {
					queryKeys = append(queryKeys, gatewaycontract.Keys.Status.Provider(key, minute, gatewaycontract.MetricSuccess), gatewaycontract.Keys.Status.Provider(key, minute, gatewaycontract.MetricFailure))
				}
			}
		}
		values, err := a.mgetChunked(ctx, queryKeys)
		if err == nil && len(values) == len(queryKeys) {
			index := 0
			for i := range items {
				calls := observation[ProviderCalls](p, "redis", "upstream_call", c, "")
				found := false
				for _, key := range keys[i] {
					minutes := make([]ProviderCalls, p.minutes())
					candidate := ProviderCalls{}
					exists, valid := false, true
					for minute := c.Start.Unix() / 60; minute < c.End.Unix()/60; minute++ {
						entry := &minutes[int(minute-p.Start.Unix()/60)]
						for j := 0; j < 2; j++ {
							raw := values[index]
							index++
							if raw == nil {
								continue
							}
							exists = true
							count, e := strconv.ParseInt(fmt.Sprint(raw), 10, 64)
							if e != nil || count < 0 {
								valid = false
								continue
							}
							if j == 0 {
								entry.Success = count
								candidate.Success += count
							} else {
								entry.Failure = count
								candidate.Failure += count
							}
						}
						entry.Total = entry.Success + entry.Failure
					}
					if !found && exists {
						found = true
						calls.Identity = providerIdentity(items[i], key)
						candidate.Total = candidate.Success + candidate.Failure
						if valid {
							calls.Value = &candidate
							rows[i].Minutes = minutes
						} else {
							calls = missingObservation(calls, "error", "invalid_source_value")
						}
					}
				}
				if !found {
					calls = missingObservation(calls, "no_samples", "no_source_samples")
				}
				rows[i].Metric = calls
			}
			return rows
		}
		redisFailed = true
	}
	for i := range items {
		perf, key, coverage := a.providerMemory(p, keys[i])
		calls := observation[ProviderCalls](p, "memory", "upstream_call", coverage, providerIdentity(items[i], key))
		if coverage.Start != nil {
			calls.Value = &ProviderCalls{Total: perf.UpstreamSuccess + perf.UpstreamFailure, Success: perf.UpstreamSuccess, Failure: perf.UpstreamFailure}
			rows[i].Minutes = make([]ProviderCalls, p.minutes())
			for minute := coverage.Start.Unix() / 60; minute < coverage.End.Unix()/60; minute++ {
				minutePerf := a.memory().GetProviderMinutePerf(key, minute)
				success, failure := minutePerf.UpstreamSuccess, minutePerf.UpstreamFailure
				rows[i].Minutes[int(minute-p.Start.Unix()/60)] = ProviderCalls{Total: success + failure, Success: success, Failure: failure}
			}
		}
		if perf.LegacyProviderRequests > 0 {
			if calls.Value != nil && calls.Value.Total > 0 {
				calls.State, calls.Reason = "partial", "upstream_samples_unavailable"
			} else {
				calls = missingObservation(calls, "no_samples", "upstream_samples_unavailable")
				rows[i].Minutes = nil
			}
		}
		if redisFailed && calls.Value != nil {
			calls.State = "partial"
			calls.Reason = "redis_unavailable"
		}
		if redisFailed && calls.Value == nil {
			calls = missingObservation(calls, "error", "redis_unavailable")
		}
		rows[i].Metric = calls
	}
	return rows
}

func (a *Reader) readProviderPerformance(ctx context.Context, items []ProviderHealth, keys [][]string, p windowPlan) {
	if a.isPrometheusAvailable(ctx) {
		a.readProviderPrometheus(ctx, items, keys, p)
		return
	}
	for i := range items {
		perf, key, c := a.providerMemory(p, keys[i])
		population := "successful_provider_requests"
		if perf.LegacyProviderRequests > 0 {
			population = "attributed_provider_requests"
		}
		base := observation[float64](p, "memory", population, c, providerIdentity(items[i], key))
		value := func(numerator float64, denominator int64) MetricObservation[float64] {
			m := base
			if c.Start == nil {
				return m
			}
			if denominator <= 0 {
				return missingObservation(m, "no_samples", "no_source_samples")
			}
			v := numerator / float64(denominator)
			m.Value = &v
			return m
		}
		items[i].AvgLatencyMs = value(float64(perf.LatencySumMs), perf.LatencyCount)
		items[i].AvgTTFTMs = value(float64(perf.TTFTSum), perf.TTFTCount)
		items[i].Otps = value(float64(perf.Output)*1000, perf.DurationMs)
		items[i].TotalCost = value(perf.Cost, 1)
		tokens := observation[int64](p, "memory", population, c, base.Identity)
		if c.Start != nil && perf.RequestSamples > 0 {
			v := perf.InputTokens + perf.OutputTokens
			tokens.Value = &v
		} else if c.Start != nil {
			tokens = missingObservation(tokens, "no_samples", "no_source_samples")
		}
		items[i].TotalTokens = tokens
		if perf.RequestSamples == 0 && c.Start != nil {
			items[i].TotalCost = missingObservation(base, "no_samples", "no_source_samples")
		}
	}
}

func (a *Reader) readProviderPrometheus(ctx context.Context, items []ProviderHealth, keys [][]string, p windowPlan) {
	duration := fmt.Sprintf("%ds", int64(p.End.Sub(p.Start)/time.Second))
	queries := []string{
		fmt.Sprintf(`sum by (provider) (increase(%s[%s])) / sum by (provider) (increase(%s[%s]))`, mRequestDurationSum, duration, mRequestDurationCount, duration),
		fmt.Sprintf(`sum by (provider) (increase(%s[%s])) / sum by (provider) (increase(%s[%s]))`, mTtftSum, duration, mTtftCount, duration),
		fmt.Sprintf(`sum by (provider) (increase(%s{type=~"input|output"}[%s]))`, mTokensTotal, duration),
		fmt.Sprintf(`sum by (provider) (increase(%s{type="output"}[%s])) / sum by (provider) (increase(%s[%s]))`, mTokensTotal, duration, mRequestDurationSum, duration),
		fmt.Sprintf(`sum by (provider) (increase(%s[%s]))`, mCostTotal, duration),
	}
	vectors := make([]metricVector, len(queries))
	probeCtx, probe := withPlan(ctx, p)
	source(probeCtx, "prometheus")
	var reads sync.WaitGroup
	reads.Add(len(queries) + 1)
	for i, query := range queries {
		go func(index int, expression string) {
			defer reads.Done()
			vectors[index] = a.prometheusVector(ctx, expression, "provider", p)
		}(i, query)
	}
	go func() { defer reads.Done(); a.checkPrometheusCoverage(probeCtx, probe) }()
	reads.Wait()
	coverage := Coverage{Reason: "coverage_unverified"}
	if probe.audit.coverage != nil {
		coverage = *probe.audit.coverage
	}
	for i := range items {
		selected := ""
		for _, key := range keys[i] {
			present := false
			for _, v := range vectors {
				if _, ok := v.values[key]; ok {
					present = true
				}
			}
			if present {
				selected = key
				break
			}
		}
		metric := func(index int, factor float64) MetricObservation[float64] {
			m := observation[float64](p, "prometheus", "final_provider_requests", coverage, providerIdentity(items[i], selected))
			v := vectors[index]
			if v.state != "ok" {
				return missingObservation(m, v.state, v.reason)
			}
			n := v.values[selected]
			if n == nil {
				return missingObservation(m, "no_samples", "no_source_samples")
			}
			number := *n * factor
			if math.IsNaN(number) || math.IsInf(number, 0) {
				return missingObservation(m, "error", "invalid_source_value")
			}
			m.Value = &number
			if coverage.Start == nil {
				m.State = "partial"
				m.Reason = "coverage_unverified"
			}
			return m
		}
		items[i].AvgLatencyMs = metric(0, 1000)
		items[i].AvgTTFTMs = metric(1, 1000)
		items[i].Otps = metric(3, 1)
		items[i].TotalCost = metric(4, 1)
		items[i].TotalTokens = integerObservation(metric(2, 1))
	}
}

func (a *Reader) readProviderInventory(ctx context.Context, items []ProviderHealth, p windowPlan) {
	instant := p
	instant.Window.Start = p.Observed
	instant.Window.End = p.Observed
	c := Coverage{Start: &p.Observed, End: &p.Observed}
	ids := make([]string, len(items))
	for i := range items {
		ids[i] = items[i].ProviderID
		items[i].EndpointCount = observation[int64](instant, "catalog", "current_inventory", c, "")
	}
	var endpoints []rschema.Endpoint
	err := a.db.WithContext(ctx).Select("id", "provider_id").Where("provider_id IN ?", ids).Find(&endpoints).Error
	runtimeSource := "memory"
	open := a.memory().GetOpenEndpoints()
	var runtimeErr error
	if a.redis != nil {
		runtimeSource = "redis"
		open, runtimeErr = a.redis.SMembers(ctx, gatewaycontract.Keys.Circuit.OpenEndpoints).Result()
	}
	openSet := map[string]bool{}
	for _, id := range open {
		openSet[id] = true
	}
	for i := range items {
		m := observation[int64](instant, runtimeSource, "current_inventory", c, "")
		if err != nil {
			items[i].EndpointCount = missingObservation(items[i].EndpointCount, "error", "source_unavailable")
			items[i].OpenBreakerCount = missingObservation(m, "error", "inventory_unavailable")
			continue
		}
		var count, breakers int64
		for _, ep := range endpoints {
			if ep.ProviderID == items[i].ProviderID {
				count++
				if openSet[ep.ID] {
					breakers++
				}
			}
		}
		items[i].EndpointCount.Value = &count
		if runtimeErr != nil {
			m = missingObservation(m, "error", "source_unavailable")
		} else {
			m.Value = &breakers
		}
		items[i].OpenBreakerCount = m
	}
}

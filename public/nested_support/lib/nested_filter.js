/**
 * Helpers that keep nested aggregations in sync with the filters that are
 * applied to a request.
 *
 * A filter on a nested field is translated into a `nested` query. That query
 * limits the parent documents returned by Elasticsearch, but it does not limit
 * the nested documents seen by a `nested` aggregation, so a terms aggregation
 * on the nested field still returns every value of every nested object of the
 * matching parent documents. To make the aggregation reflect the filter as
 * well, the inner query of each nested query is copied into a `filter`
 * aggregation that is injected right below the matching `nested` aggregation.
 */

export const NESTED_FILTER_AGG = 'nested_filter';

function toArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function collectNestedQueries(query, path, collected, negated) {
  if (!query || typeof query !== 'object') return;

  if (query.nested) {
    const nested = query.nested;
    if (nested.path === path) {
      // A negated nested query must not become a positive filter inside the
      // nested aggregation, as that would invert its meaning.
      if (!negated && nested.query) {
        collected.push(nested.query);
      }
    } else if (nested.query) {
      collectNestedQueries(nested.query, path, collected, negated);
    }
    return;
  }

  if (query.bool) {
    ['must', 'filter', 'should'].forEach(key => {
      toArray(query.bool[key]).forEach(clause => {
        collectNestedQueries(clause, path, collected, negated);
      });
    });
    toArray(query.bool.must_not).forEach(clause => {
      collectNestedQueries(clause, path, collected, true);
    });
    return;
  }

  if (query.constant_score) {
    collectNestedQueries(query.constant_score.filter, path, collected, negated);
  }
}

export function collectNestedQueriesForPath(query, path) {
  const collected = [];
  collectNestedQueries(query, path, collected, false);
  return collected;
}

export function findNestedPaths(aggs, paths = []) {
  if (!aggs || typeof aggs !== 'object') return paths;

  Object.keys(aggs).forEach(key => {
    const agg = aggs[key];
    if (!agg || typeof agg !== 'object') return;

    const path = agg.nested && agg.nested.path;
    if (path && paths.indexOf(path) === -1) {
      paths.push(path);
    }
    if (agg.aggs) {
      findNestedPaths(agg.aggs, paths);
    }
  });

  return paths;
}

export function injectNestedFilters(aggs, queriesByPath) {
  if (!aggs || typeof aggs !== 'object') return aggs;

  Object.keys(aggs).forEach(key => {
    const agg = aggs[key];
    if (!agg || typeof agg !== 'object') return;

    const path = agg.nested && agg.nested.path;
    if (path && queriesByPath[path]) {
      const subAggs = agg.aggs || {};
      injectNestedFilters(subAggs, queriesByPath);

      const queries = queriesByPath[path];
      const filterQuery = queries.length === 1 ? queries[0] : { bool: { must: queries } };
      const filterAgg = { filter: filterQuery };
      if (Object.keys(subAggs).length) {
        filterAgg.aggs = subAggs;
      }
      agg.aggs = {};
      agg.aggs[NESTED_FILTER_AGG] = filterAgg;
    } else if (agg.aggs) {
      injectNestedFilters(agg.aggs, queriesByPath);
    }
  });

  return aggs;
}

/**
 * Move the nested parts of a request query into the matching nested
 * aggregations. The request body is modified in place and returned.
 */
export function applyNestedFilters(body) {
  if (!body || !body.query) return body;

  const aggs = body.aggs || body.aggregations;
  if (!aggs) return body;

  const paths = findNestedPaths(aggs);
  if (!paths.length) return body;

  const queriesByPath = {};
  paths.forEach(path => {
    const queries = collectNestedQueriesForPath(body.query, path);
    if (queries.length) {
      queriesByPath[path] = queries;
    }
  });

  if (!Object.keys(queriesByPath).length) return body;

  injectNestedFilters(aggs, queriesByPath);
  return body;
}

/**
 * Find the response of an aggregation below a `nested` aggregation response.
 * The nested aggregation may be wrapped in one or more injected filter
 * aggregations.
 */
export function getNestedResponse(bucket, aggId) {
  if (!bucket || typeof bucket !== 'object') return undefined;
  if (bucket[aggId] !== undefined) return bucket[aggId];

  const filterBucket = bucket[NESTED_FILTER_AGG];
  if (filterBucket !== undefined) {
    return getNestedResponse(filterBucket, aggId);
  }

  return undefined;
}

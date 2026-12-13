import { find } from 'lodash';
import { getNestedResponse } from '../../lib/nested_filter';

export function getPercentileValue(agg, bucket) {
  let valueBucket = bucket;
  if (bucket['nested_' + agg.parentId]) {
	  valueBucket = bucket['nested_' + agg.parentId];
  }
  const parentBucket = getNestedResponse(valueBucket, agg.parentId);
  const values = parentBucket && parentBucket.values;
  const percentile = find(values, value => agg.key === value.key);
  return percentile ? percentile.value : NaN;
}

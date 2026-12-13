import * as searchSourceLib from 'ui/courier/search_source/search_source';
import { applyNestedFilters } from '../../lib/nested_filter';

const originalSearchSourceProvider = searchSourceLib.SearchSourceProvider;

searchSourceLib.SearchSourceProvider = function (Promise, Private, config) {
  const SearchSource = originalSearchSourceProvider(Promise, Private, config);

  if (!SearchSource.prototype.__nestedFilterPatched) {
    const originalFlatten = SearchSource.prototype._flatten;

    SearchSource.prototype._flatten = function () {
      return Promise.resolve(originalFlatten.call(this)).then(flatData => {
        if (flatData && flatData.body) {
          applyNestedFilters(flatData.body);
        }
        return flatData;
      });
    };

    SearchSource.prototype.__nestedFilterPatched = true;
  }

  return SearchSource;
};

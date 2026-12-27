const { append, intersect, normalize, subtract } = require('multi-integer-range');

// A mutable set of integer ranges.
module.exports = class MultiRange {
    constructor(ranges) {
        this.ranges = normalize(ranges);
    }

    append(other) {
        this.ranges = append(this.ranges, other.ranges);
        return this;
    }

    appendRange(start, end) {
        this.ranges = append(this.ranges, [[start, end]]);
        return this;
    }

    subtract(other) {
        this.ranges = subtract(this.ranges, other.ranges);
        return this;
    }

    intersect(other) {
        this.ranges = intersect(this.ranges, other.ranges);
        return this;
    }
};

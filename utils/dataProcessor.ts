
import { DatasetSummary, ColumnProfile } from "../types";

export function parseCSV(csvText: string): any[] {
  const lines = csvText.trim().split('\n');
  if (lines.length === 0) return [];
  
  // Basic CSV parser that handles quoted values with commas
  const parseLine = (line: string) => {
    const result = [];
    let startValueIndex = 0;
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') inQuotes = !inQuotes;
      if (!inQuotes && line[i] === ',') {
        result.push(line.substring(startValueIndex, i).replace(/^"|"$/g, '').trim());
        startValueIndex = i + 1;
      }
    }
    result.push(line.substring(startValueIndex).replace(/^"|"$/g, '').trim());
    return result;
  };

  const headers = parseLine(lines[0]);
  return lines.slice(1).map(line => {
    const values = parseLine(line);
    const obj: any = {};
    headers.forEach((header, i) => {
      let val: any = values[i];
      if (val === undefined || val === '') {
        val = null;
      } else if (!isNaN(Number(val)) && val.trim() !== '') {
        val = Number(val);
      } else if (val?.toLowerCase() === 'true') {
        val = true;
      } else if (val?.toLowerCase() === 'false') {
        val = false;
      }
      obj[header] = val;
    });
    return obj;
  });
}

export function generateSummary(data: any[]): DatasetSummary {
  if (data.length === 0) {
    return { rowCount: 0, columnCount: 0, columns: [], preview: [] };
  }

  const keys = Object.keys(data[0]);
  const columns: ColumnProfile[] = keys.map(key => {
    const values = data.map(row => row[key]);
    const nonNullValues = values.filter(v => v !== null && v !== undefined);
    const uniqueValues = new Set(nonNullValues);
    
    // Determine type based on majority of non-null values
    const firstNonEmpty = nonNullValues[0];
    let type: 'string' | 'number' | 'date' | 'boolean' = 'string';
    if (typeof firstNonEmpty === 'number') type = 'number';
    else if (typeof firstNonEmpty === 'boolean') type = 'boolean';
    else if (typeof firstNonEmpty === 'string' && !isNaN(Date.parse(firstNonEmpty)) && isNaN(Number(firstNonEmpty))) type = 'date';

    const profile: ColumnProfile = {
      name: key,
      type,
      uniqueCount: uniqueValues.size,
      nullCount: data.length - nonNullValues.length,
      sample: nonNullValues.slice(0, 5)
    };

    if (type === 'number') {
      const nums = (nonNullValues as number[]).sort((a, b) => a - b);
      const sum = nums.reduce((a, b) => a + b, 0);
      const mean = sum / nums.length;
      
      // Median
      let median;
      const mid = Math.floor(nums.length / 2);
      if (nums.length % 2 === 0) {
        median = (nums[mid - 1] + nums[mid]) / 2;
      } else {
        median = nums[mid];
      }

      // Std Dev
      const variance = nums.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / nums.length;
      const stdDev = Math.sqrt(variance);

      profile.count = nums.length;
      profile.min = nums[0];
      profile.max = nums[nums.length - 1];
      profile.mean = mean;
      profile.median = median;
      profile.stdDev = stdDev;
    } else if (type === 'string' || type === 'boolean') {
      const counts: Record<string, number> = {};
      nonNullValues.forEach(v => {
        const s = String(v);
        counts[s] = (counts[s] || 0) + 1;
      });
      profile.topValues = Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([value, count]) => ({ value, count }));
    }

    return profile;
  });

  return {
    rowCount: data.length,
    columnCount: columns.length,
    columns,
    preview: data.slice(0, 8)
  };
}

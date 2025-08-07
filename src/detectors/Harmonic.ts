export type TCandle = {
  open: number;
  high: number;
  low: number;
  close: number;
  time: number;
}

export interface HarmonicPatternConfig {
  lookbackPeriod: number;
  minConfidence: number;
  tolerance: number;
  minSwingStrength: number;
}

export interface HarmonicPatternResult {
  type: 'Gartley' | 'Butterfly' | 'Bat' | 'Crab' | 'Cypher' | 'Shark';
  direction: 'bullish' | 'bearish';
  confidence: number;
  points: {
    X: number;
    A: number;
    B: number;
    C: number;
    D: number;
  };
  indices: {
    X: number;
    A: number;
    B: number;
    C: number;
    D: number;
  };
  completion: number;
}

export class HarmonicPattern {
  private config: HarmonicPatternConfig;

  constructor(config: HarmonicPatternConfig) {
    this.config = config;
  }

  public updateConfig(newConfig: Partial<HarmonicPatternConfig>): void {
    this.config = { ...this.config, ...newConfig };
  }

  public updateLookbackPeriod(lookbackPeriod: number): void {
    this.config.lookbackPeriod = lookbackPeriod;
  }

  public updateMinConfidence(minConfidence: number): void {
    this.config.minConfidence = minConfidence;
  }

  public updateTolerance(tolerance: number): void {
    this.config.tolerance = tolerance;
  }

  public updateMinSwingStrength(minSwingStrength: number): void {
    this.config.minSwingStrength = minSwingStrength;
  }

  public getConfig(): HarmonicPatternConfig {
    return { ...this.config };
  }

  public detectAllPatterns(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    
    patterns.push(...this.detectGartleyPattern(data));
    patterns.push(...this.detectButterflyPattern(data));
    patterns.push(...this.detectBatPattern(data));
    patterns.push(...this.detectCrabPattern(data));
    patterns.push(...this.detectCypherPattern(data));
    patterns.push(...this.detectSharkPattern(data));
    
    return this.getUniquePatterns(patterns);
  }

  public detectGartleyPattern(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    const swings = this.findSignificantSwings(data);
    
    for (let i = 0; i < swings.length - 4; i++) {
      const swingSequence = swings.slice(i, i + 5);
      
      if (!this.validateSwingSequence(swingSequence) || !this.validatePatternStrength(swingSequence)) {
        continue;
      }
      
      const X = swingSequence[0];
      const A = swingSequence[1];
      const B = swingSequence[2];
      const C = swingSequence[3];
      const D = swingSequence[4];

      // verify correct structure for Gartley
      const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high' && D.type === 'low';
      const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low' && D.type === 'high';
      
      if (!isBullishStructure && !isBearishStructure) {
        continue;
      }

      // calculate proportions
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      const CD = Math.abs(D.price - C.price);
      const XA = Math.abs(A.price - X.price);

      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      const CD_BC = CD / BC;

      // proportions of the Gartley pattern
      const targetAB_XA = 0.618;
      const targetBC_AB = 0.382;
      const targetCD_BC = 1.272;

      // verify proportions
      const abMatch = Math.abs(AB_XA - targetAB_XA) <= this.config.tolerance;
      const bcMatch = Math.abs(BC_AB - targetBC_AB) <= this.config.tolerance;
      const cdMatch = Math.abs(CD_BC - targetCD_BC) <= this.config.tolerance;

      // verify reversal zone
      const D_XA = Math.abs(D.price - X.price) / XA;
      const targetD_XA = 0.786;
      const dInReversalZone = Math.abs(D_XA - targetD_XA) <= this.config.tolerance;

      if (abMatch && bcMatch && cdMatch && dInReversalZone) {
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC], [targetAB_XA, targetBC_AB, targetCD_BC]);
        
        if (confidence >= this.config.minConfidence) {
          patterns.push({
            type: 'Gartley',
            direction: isBullishStructure ? 'bullish' : 'bearish',
            confidence,
            points: { X: X.price, A: A.price, B: B.price, C: C.price, D: D.price },
            indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: D.index },
            completion: 100
          });
        }
      }
    }

    return patterns;
  }

  public detectButterflyPattern(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    const swings = this.findSignificantSwings(data);
    
    for (let i = 0; i < swings.length - 4; i++) {
      const swingSequence = swings.slice(i, i + 5);
      
      if (!this.validateSwingSequence(swingSequence) || !this.validatePatternStrength(swingSequence)) {
        continue;
      }
      
      const X = swingSequence[0];
      const A = swingSequence[1];
      const B = swingSequence[2];
      const C = swingSequence[3];
      const D = swingSequence[4];

      // calculate proportions
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      const CD = Math.abs(D.price - C.price);
      const XA = Math.abs(A.price - X.price);

      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      const CD_BC = CD / BC;

      // proportions of the Butterfly pattern
      const targetAB_XA = 0.786;
      const targetBC_AB = 0.382;
      const targetCD_BC = 1.618;

      // verify proportions (BC/AB can be 0.382 or 0.886)
      const abMatch = Math.abs(AB_XA - targetAB_XA) <= this.config.tolerance;
      const bcMatch = Math.abs(BC_AB - targetBC_AB) <= this.config.tolerance || Math.abs(BC_AB - 0.886) <= this.config.tolerance;
      const cdMatch = Math.abs(CD_BC - targetCD_BC) <= this.config.tolerance;

      if (abMatch && bcMatch && cdMatch) {
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC], [targetAB_XA, targetBC_AB, targetCD_BC]);
        
        if (confidence >= this.config.minConfidence) {
          patterns.push({
            type: 'Butterfly',
            direction: X.type === 'low' ? 'bullish' : 'bearish',
            confidence,
            points: { X: X.price, A: A.price, B: B.price, C: C.price, D: D.price },
            indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: D.index },
            completion: 100
          });
        }
      }
    }

    return patterns;
  }

  public detectBatPattern(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    const swings = this.findSignificantSwings(data);
    
    for (let i = 0; i < swings.length - 4; i++) {
      const swingSequence = swings.slice(i, i + 5);
      
      if (!this.validateSwingSequence(swingSequence) || !this.validatePatternStrength(swingSequence)) {
        continue;
      }
      
      const X = swingSequence[0];
      const A = swingSequence[1];
      const B = swingSequence[2];
      const C = swingSequence[3];
      const D = swingSequence[4];

      // calculate proportions
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      const CD = Math.abs(D.price - C.price);
      const XA = Math.abs(A.price - X.price);

      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      const CD_BC = CD / BC;

      // proportions of the Bat pattern
      const targetAB_XA = 0.382;
      const targetBC_AB = 0.382;
      const targetCD_BC = 2.618;

      // verify proportions (AB/XA can be 0.382 or 0.5, BC/AB can be 0.382 or 0.886)
      const abMatch = Math.abs(AB_XA - targetAB_XA) <= this.config.tolerance || Math.abs(AB_XA - 0.5) <= this.config.tolerance;
      const bcMatch = Math.abs(BC_AB - targetBC_AB) <= this.config.tolerance || Math.abs(BC_AB - 0.886) <= this.config.tolerance;
      const cdMatch = Math.abs(CD_BC - targetCD_BC) <= this.config.tolerance;

      if (abMatch && bcMatch && cdMatch) {
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC], [targetAB_XA, targetBC_AB, targetCD_BC]);
        
        if (confidence >= this.config.minConfidence) {
          patterns.push({
            type: 'Bat',
            direction: X.type === 'low' ? 'bullish' : 'bearish',
            confidence,
            points: { X: X.price, A: A.price, B: B.price, C: C.price, D: D.price },
            indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: D.index },
            completion: 100
          });
        }
      }
    }

    return patterns;
  }

  public detectCrabPattern(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    const swings = this.findSignificantSwings(data);
    
    for (let i = 0; i < swings.length - 4; i++) {
      const swingSequence = swings.slice(i, i + 5);
      
      if (!this.validateSwingSequence(swingSequence) || !this.validatePatternStrength(swingSequence)) {
        continue;
      }
      
      const X = swingSequence[0];
      const A = swingSequence[1];
      const B = swingSequence[2];
      const C = swingSequence[3];
      const D = swingSequence[4];

      // calculate proportions
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      const CD = Math.abs(D.price - C.price);
      const XA = Math.abs(A.price - X.price);

      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      const CD_BC = CD / BC;

      // proportions of the Crab pattern
      const targetAB_XA = 0.382;
      const targetBC_AB = 0.382;
      const targetCD_BC = 3.618;

      // verify proportions (AB/XA can be 0.382 or 0.618, BC/AB can be 0.382 or 0.886)
      const abMatch = Math.abs(AB_XA - targetAB_XA) <= this.config.tolerance || Math.abs(AB_XA - 0.618) <= this.config.tolerance;
      const bcMatch = Math.abs(BC_AB - targetBC_AB) <= this.config.tolerance || Math.abs(BC_AB - 0.886) <= this.config.tolerance;
      const cdMatch = Math.abs(CD_BC - targetCD_BC) <= this.config.tolerance;

      if (abMatch && bcMatch && cdMatch) {
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC], [targetAB_XA, targetBC_AB, targetCD_BC]);
        
        if (confidence >= this.config.minConfidence) {
          const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high' && D.type === 'low';
          const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low' && D.type === 'high';
          
          let direction: 'bullish' | 'bearish';
          if (isBullishStructure) {
            direction = 'bullish';
          } else if (isBearishStructure) {
            direction = 'bearish';
          } else {
            const totalMovement = D.price - X.price;
            direction = totalMovement < 0 ? 'bullish' : 'bearish';
          }
          
          patterns.push({
            type: 'Crab',
            direction,
            confidence,
            points: { X: X.price, A: A.price, B: B.price, C: C.price, D: D.price },
            indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: D.index },
            completion: 100
          });
        }
      }
    }

    return patterns;
  }

  public detectCypherPattern(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    const swings = this.findSignificantSwings(data);
    
    for (let i = 0; i < swings.length - 4; i++) {
      const swingSequence = swings.slice(i, i + 5);
      
      if (!this.validateSwingSequence(swingSequence) || !this.validatePatternStrength(swingSequence)) {
        continue;
      }
      
      const X = swingSequence[0];
      const A = swingSequence[1];
      const B = swingSequence[2];
      const C = swingSequence[3];
      const D = swingSequence[4];

      // calculate proportions
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      const CD = Math.abs(D.price - C.price);
      const XA = Math.abs(A.price - X.price);

      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      const CD_BC = CD / BC;

      // proportions of the Cypher pattern
      const targetAB_XA = 0.382;
      const targetBC_AB = 1.13;
      const targetCD_BC = 1.414;

      // verify proportions (AB/XA can be 0.382 or 0.618)
      const abMatch = Math.abs(AB_XA - targetAB_XA) <= this.config.tolerance || Math.abs(AB_XA - 0.618) <= this.config.tolerance;
      const bcMatch = Math.abs(BC_AB - targetBC_AB) <= this.config.tolerance;
      const cdMatch = Math.abs(CD_BC - targetCD_BC) <= this.config.tolerance;

      if (abMatch && bcMatch && cdMatch) {
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC], [targetAB_XA, targetBC_AB, targetCD_BC]);
        
        if (confidence >= this.config.minConfidence) {
          const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high' && D.type === 'low';
          const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low' && D.type === 'high';
          
          let direction: 'bullish' | 'bearish';
          if (isBullishStructure) {
            direction = 'bullish';
          } else if (isBearishStructure) {
            direction = 'bearish';
          } else {
            const totalMovement = D.price - X.price;
            direction = totalMovement < 0 ? 'bullish' : 'bearish';
          }
          
          patterns.push({
            type: 'Cypher',
            direction,
            confidence,
            points: { X: X.price, A: A.price, B: B.price, C: C.price, D: D.price },
            indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: D.index },
            completion: 100
          });
        }
      }
    }

    return patterns;
  }

  public detectSharkPattern(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    const swings = this.findSignificantSwings(data);
    
    for (let i = 0; i < swings.length - 4; i++) {
      const swingSequence = swings.slice(i, i + 5);
      
      if (!this.validateSwingSequence(swingSequence) || !this.validatePatternStrength(swingSequence)) {
        continue;
      }
      
      const X = swingSequence[0];
      const A = swingSequence[1];
      const B = swingSequence[2];
      const C = swingSequence[3];
      const D = swingSequence[4];

      // calculate proportions
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      const CD = Math.abs(D.price - C.price);
      const XA = Math.abs(A.price - X.price);

      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      const CD_BC = CD / BC;

      // proportions of the Shark pattern
      const targetAB_XA = 1.13;
      const targetBC_AB = 1.618;
      const targetCD_BC = 0.886;

      // verify proportions
      const abMatch = Math.abs(AB_XA - targetAB_XA) <= this.config.tolerance;
      const bcMatch = Math.abs(BC_AB - targetBC_AB) <= this.config.tolerance;
      const cdMatch = Math.abs(CD_BC - targetCD_BC) <= this.config.tolerance;

      if (abMatch && bcMatch && cdMatch) {
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC], [targetAB_XA, targetBC_AB, targetCD_BC]);
        
        if (confidence >= this.config.minConfidence) {
          const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high' && D.type === 'low';
          const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low' && D.type === 'high';
          
          let direction: 'bullish' | 'bearish';
          if (isBullishStructure) {
            direction = 'bullish';
          } else if (isBearishStructure) {
            direction = 'bearish';
          } else {
            const totalMovement = D.price - X.price;
            direction = totalMovement < 0 ? 'bullish' : 'bearish';
          }
          
          patterns.push({
            type: 'Shark',
            direction,
            confidence,
            points: { X: X.price, A: A.price, B: B.price, C: C.price, D: D.price },
            indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: D.index },
            completion: 100
          });
        }
      }
    }

    return patterns;
  }

  public detectCypherPatternRealTime(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    
    // Precisamos de pelo menos 4 swings para ter X, A, B, C
    for (let i = 4; i < data.length; i++) {
      const currentData = data.slice(0, i + 1);
      const swings = this.findSignificantSwingsRealTime(currentData);
      
      if (swings.length < 4) continue;
      
      // Pegar os últimos 4 swings como X, A, B, C
      const last4Swings = swings.slice(-4);
      if (!this.validateSwingSequenceIncomplete(last4Swings)) continue;
      
      const X = last4Swings[0];
      const A = last4Swings[1];
      const B = last4Swings[2];
      const C = last4Swings[3];
      
      // Verificar se a estrutura está correta para Cypher (X low, A high, B low, C high)
      const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high';
      const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low';
      
      if (!isBullishStructure && !isBearishStructure) continue;
      
      // Calcular proporções XA, AB, BC
      const XA = Math.abs(A.price - X.price);
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      
      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      
      // Verificar se as proporções XA e BC estão corretas para Cypher
      // Cypher: AB = 0.382 * XA, BC = 1.13 * AB
      const tolerance = this.config.tolerance;
      const isValidXABC = 
        Math.abs(AB_XA - 0.382) <= tolerance &&
        Math.abs(BC_AB - 1.13) <= tolerance;
      
      if (!isValidXABC) continue;
      
      // Testar o candle atual como potencial ponto D
      const currentCandle = data[i];
      const potentialD = {
        index: i,
        price: isBullishStructure ? currentCandle.low : currentCandle.high,
        type: isBullishStructure ? 'low' : 'high'
      };
      
      // Calcular CD e XD
      const CD = Math.abs(potentialD.price - C.price);
      const XD = Math.abs(potentialD.price - X.price);
      
      const CD_BC = CD / BC;
      const XD_XA = XD / XA;
      
      // Verificar se as proporções do Cypher são válidas
      // Cypher: CD = 1.414 * BC, XD = 0.786 * XA
      const isValidCypher = 
        Math.abs(CD_BC - 1.414) <= tolerance &&
        Math.abs(XD_XA - 0.786) <= tolerance;
      
      if (isValidCypher) {
        const direction = isBullishStructure ? "bullish" : "bearish";
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC, XD_XA], [0.382, 1.13, 1.414, 0.786]);
        
        patterns.push({
          type: "Cypher",
          direction,
          confidence,
          points: { X: X.price, A: A.price, B: B.price, C: C.price, D: potentialD.price },
          indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: potentialD.index },
          completion: 100
        });
      }
    }
    
    return this.getUniquePatterns(patterns);
  }

  public detectGartleyPatternRealTime(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    
    for (let i = 4; i < data.length; i++) {
      const currentData = data.slice(0, i + 1);
      const swings = this.findSignificantSwingsRealTime(currentData);
      
      if (swings.length < 4) continue;
      
      const last4Swings = swings.slice(-4);
      if (!this.validateSwingSequenceIncomplete(last4Swings)) continue;
      
      const X = last4Swings[0];
      const A = last4Swings[1];
      const B = last4Swings[2];
      const C = last4Swings[3];
      
      const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high';
      const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low';
      
      if (!isBullishStructure && !isBearishStructure) continue;
      
      const XA = Math.abs(A.price - X.price);
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      
      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      
      // Gartley: AB = 0.618 * XA, BC = 0.382 * AB
      const tolerance = this.config.tolerance;
      const isValidXABC = 
        Math.abs(AB_XA - 0.618) <= tolerance &&
        Math.abs(BC_AB - 0.382) <= tolerance;
      
      if (!isValidXABC) continue;
      
      const currentCandle = data[i];
      const potentialD = {
        index: i,
        price: isBullishStructure ? currentCandle.low : currentCandle.high,
        type: isBullishStructure ? 'low' : 'high'
      };
      
      const CD = Math.abs(potentialD.price - C.price);
      const XD = Math.abs(potentialD.price - X.price);
      
      const CD_BC = CD / BC;
      const XD_XA = XD / XA;
      
      // Gartley: CD = 1.272 * BC, XD = 0.786 * XA
      const isValidGartley = 
        Math.abs(CD_BC - 1.272) <= tolerance &&
        Math.abs(XD_XA - 0.786) <= tolerance;
      
      if (isValidGartley) {
        const direction = isBullishStructure ? "bullish" : "bearish";
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC, XD_XA], [0.618, 0.382, 1.272, 0.786]);
        
        patterns.push({
          type: "Gartley",
          direction,
          confidence,
          points: { X: X.price, A: A.price, B: B.price, C: C.price, D: potentialD.price },
          indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: potentialD.index },
          completion: 100
        });
      }
    }
    
    return this.getUniquePatterns(patterns);
  }

  public detectButterflyPatternRealTime(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    
    for (let i = 4; i < data.length; i++) {
      const currentData = data.slice(0, i + 1);
      const swings = this.findSignificantSwingsRealTime(currentData);
      
      if (swings.length < 4) continue;
      
      const last4Swings = swings.slice(-4);
      if (!this.validateSwingSequenceIncomplete(last4Swings)) continue;
      
      const X = last4Swings[0];
      const A = last4Swings[1];
      const B = last4Swings[2];
      const C = last4Swings[3];
      
      const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high';
      const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low';
      
      if (!isBullishStructure && !isBearishStructure) continue;
      
      const XA = Math.abs(A.price - X.price);
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      
      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      
      // Butterfly: AB = 0.786 * XA, BC = 0.382 * AB
      const tolerance = this.config.tolerance;
      const isValidXABC = 
        Math.abs(AB_XA - 0.786) <= tolerance &&
        Math.abs(BC_AB - 0.382) <= tolerance;
      
      if (!isValidXABC) continue;
      
      const currentCandle = data[i];
      const potentialD = {
        index: i,
        price: isBullishStructure ? currentCandle.low : currentCandle.high,
        type: isBullishStructure ? 'low' : 'high'
      };
      
      const CD = Math.abs(potentialD.price - C.price);
      const XD = Math.abs(potentialD.price - X.price);
      
      const CD_BC = CD / BC;
      const XD_XA = XD / XA;
      
      // Butterfly: CD = 1.618 * BC, XD = 1.27 * XA
      const isValidButterfly = 
        Math.abs(CD_BC - 1.618) <= tolerance &&
        Math.abs(XD_XA - 1.27) <= tolerance;
      
      if (isValidButterfly) {
        const direction = isBullishStructure ? "bullish" : "bearish";
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC, XD_XA], [0.786, 0.382, 1.618, 1.27]);
        
        patterns.push({
          type: "Butterfly",
          direction,
          confidence,
          points: { X: X.price, A: A.price, B: B.price, C: C.price, D: potentialD.price },
          indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: potentialD.index },
          completion: 100
        });
      }
    }
    
    return this.getUniquePatterns(patterns);
  }

  public detectBatPatternRealTime(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    
    for (let i = 4; i < data.length; i++) {
      const currentData = data.slice(0, i + 1);
      const swings = this.findSignificantSwingsRealTime(currentData);
      
      if (swings.length < 4) continue;
      
      const last4Swings = swings.slice(-4);
      if (!this.validateSwingSequenceIncomplete(last4Swings)) continue;
      
      const X = last4Swings[0];
      const A = last4Swings[1];
      const B = last4Swings[2];
      const C = last4Swings[3];
      
      const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high';
      const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low';
      
      if (!isBullishStructure && !isBearishStructure) continue;
      
      const XA = Math.abs(A.price - X.price);
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      
      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      
      // Bat: AB = 0.382 * XA, BC = 0.382 * AB
      const tolerance = this.config.tolerance;
      const isValidXABC = 
        Math.abs(AB_XA - 0.382) <= tolerance &&
        Math.abs(BC_AB - 0.382) <= tolerance;
      
      if (!isValidXABC) continue;
      
      const currentCandle = data[i];
      const potentialD = {
        index: i,
        price: isBullishStructure ? currentCandle.low : currentCandle.high,
        type: isBullishStructure ? 'low' : 'high'
      };
      
      const CD = Math.abs(potentialD.price - C.price);
      const XD = Math.abs(potentialD.price - X.price);
      
      const CD_BC = CD / BC;
      const XD_XA = XD / XA;
      
      // Bat: CD = 2.618 * BC, XD = 0.886 * XA
      const isValidBat = 
        Math.abs(CD_BC - 2.618) <= tolerance &&
        Math.abs(XD_XA - 0.886) <= tolerance;
      
      if (isValidBat) {
        const direction = isBullishStructure ? "bullish" : "bearish";
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC, XD_XA], [0.382, 0.382, 2.618, 0.886]);
        
        patterns.push({
          type: "Bat",
          direction,
          confidence,
          points: { X: X.price, A: A.price, B: B.price, C: C.price, D: potentialD.price },
          indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: potentialD.index },
          completion: 100
        });
      }
    }
    
    return this.getUniquePatterns(patterns);
  }

  public detectCrabPatternRealTime(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    
    for (let i = 4; i < data.length; i++) {
      const currentData = data.slice(0, i + 1);
      const swings = this.findSignificantSwingsRealTime(currentData);
      
      if (swings.length < 4) continue;
      
      const last4Swings = swings.slice(-4);
      if (!this.validateSwingSequenceIncomplete(last4Swings)) continue;
      
      const X = last4Swings[0];
      const A = last4Swings[1];
      const B = last4Swings[2];
      const C = last4Swings[3];
      
      const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high';
      const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low';
      
      if (!isBullishStructure && !isBearishStructure) continue;
      
      const XA = Math.abs(A.price - X.price);
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      
      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      
      // Crab: AB = 0.382 * XA, BC = 0.886 * AB
      const tolerance = this.config.tolerance;
      const isValidXABC = 
        Math.abs(AB_XA - 0.382) <= tolerance &&
        Math.abs(BC_AB - 0.886) <= tolerance;
      
      if (!isValidXABC) continue;
      
      const currentCandle = data[i];
      const potentialD = {
        index: i,
        price: isBullishStructure ? currentCandle.low : currentCandle.high,
        type: isBullishStructure ? 'low' : 'high'
      };
      
      const CD = Math.abs(potentialD.price - C.price);
      const XD = Math.abs(potentialD.price - X.price);
      
      const CD_BC = CD / BC;
      const XD_XA = XD / XA;
      
      // Crab: CD = 3.618 * BC, XD = 1.618 * XA
      const isValidCrab = 
        Math.abs(CD_BC - 3.618) <= tolerance &&
        Math.abs(XD_XA - 1.618) <= tolerance;
      
      if (isValidCrab) {
        const direction = isBullishStructure ? "bullish" : "bearish";
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC, XD_XA], [0.382, 0.886, 3.618, 1.618]);
        
        patterns.push({
          type: "Crab",
          direction,
          confidence,
          points: { X: X.price, A: A.price, B: B.price, C: C.price, D: potentialD.price },
          indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: potentialD.index },
          completion: 100
        });
      }
    }
    
    return this.getUniquePatterns(patterns);
  }

  public detectSharkPatternRealTime(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    
    for (let i = 4; i < data.length; i++) {
      const currentData = data.slice(0, i + 1);
      const swings = this.findSignificantSwingsRealTime(currentData);
      
      if (swings.length < 4) continue;
      
      const last4Swings = swings.slice(-4);
      if (!this.validateSwingSequenceIncomplete(last4Swings)) continue;
      
      const X = last4Swings[0];
      const A = last4Swings[1];
      const B = last4Swings[2];
      const C = last4Swings[3];
      
      const isBullishStructure = X.type === 'low' && A.type === 'high' && B.type === 'low' && C.type === 'high';
      const isBearishStructure = X.type === 'high' && A.type === 'low' && B.type === 'high' && C.type === 'low';
      
      if (!isBullishStructure && !isBearishStructure) continue;
      
      const XA = Math.abs(A.price - X.price);
      const AB = Math.abs(B.price - A.price);
      const BC = Math.abs(C.price - B.price);
      
      const AB_XA = AB / XA;
      const BC_AB = BC / AB;
      
      // Shark: AB = 1.13 * XA, BC = 1.618 * AB
      const tolerance = this.config.tolerance;
      const isValidXABC = 
        Math.abs(AB_XA - 1.13) <= tolerance &&
        Math.abs(BC_AB - 1.618) <= tolerance;
      
      if (!isValidXABC) continue;
      
      const currentCandle = data[i];
      const potentialD = {
        index: i,
        price: isBullishStructure ? currentCandle.low : currentCandle.high,
        type: isBullishStructure ? 'low' : 'high'
      };
      
      const CD = Math.abs(potentialD.price - C.price);
      const XD = Math.abs(potentialD.price - X.price);
      
      const CD_BC = CD / BC;
      const XD_XA = XD / XA;
      
      // Shark: CD = 0.886 * BC, XD = 1.13 * XA
      const isValidShark = 
        Math.abs(CD_BC - 0.886) <= tolerance &&
        Math.abs(XD_XA - 1.13) <= tolerance;
      
      if (isValidShark) {
        const direction = isBullishStructure ? "bullish" : "bearish";
        const confidence = this.calculatePatternConfidence([AB_XA, BC_AB, CD_BC, XD_XA], [1.13, 1.618, 0.886, 1.13]);
        
        patterns.push({
          type: "Shark",
          direction,
          confidence,
          points: { X: X.price, A: A.price, B: B.price, C: C.price, D: potentialD.price },
          indices: { X: X.index, A: A.index, B: B.index, C: C.index, D: potentialD.index },
          completion: 100
        });
      }
    }
    
    return this.getUniquePatterns(patterns);
  }

  public detectAllPatternsRealTime(data: TCandle[]): HarmonicPatternResult[] {
    const patterns: HarmonicPatternResult[] = [];
    
    patterns.push(...this.detectGartleyPatternRealTime(data));
    patterns.push(...this.detectButterflyPatternRealTime(data));
    patterns.push(...this.detectBatPatternRealTime(data));
    patterns.push(...this.detectCrabPatternRealTime(data));
    patterns.push(...this.detectCypherPatternRealTime(data));
    patterns.push(...this.detectSharkPatternRealTime(data));
    
    return this.getUniquePatterns(patterns);
  }

  private findSignificantSwings(data: TCandle[]): { index: number; price: number; type: 'high' | 'low' }[] {
    const swings: { index: number; price: number; type: 'high' | 'low' }[] = [];
    const minSwingStrength = this.config.minSwingStrength;

    for (let i = 2; i < data.length - 2; i++) {
      const current = data[i];
      const prev1 = data[i - 1];
      const prev2 = data[i - 2];
      const next1 = data[i + 1];
      const next2 = data[i + 2];

      // detect peaks (highs)
      if (current.high > prev1.high && current.high > prev2.high && 
          current.high > next1.high && current.high > next2.high) {
        const swingStrength = (current.high - Math.min(prev1.low, prev2.low, next1.low, next2.low)) / current.high;
        if (swingStrength >= minSwingStrength) {
          swings.push({ index: i, price: current.high, type: 'high' });
        }
      }

      // detect valleys (lows)
      if (current.low < prev1.low && current.low < prev2.low && 
          current.low < next1.low && current.low < next2.low) {
        const swingStrength = (Math.max(prev1.high, prev2.high, next1.high, next2.high) - current.low) / current.low;
        if (swingStrength >= minSwingStrength) {
          swings.push({ index: i, price: current.low, type: 'low' });
        }
      }
    }

    return swings;
  }

  private findSignificantSwingsRealTime(data: TCandle[]): { index: number; price: number; type: 'high' | 'low' }[] {
    const swings: { index: number; price: number; type: 'high' | 'low' }[] = [];
    
    for (let i = 1; i < data.length - 1; i++) {
      const prev = data[i - 1];
      const current = data[i];
      const next = data[i + 1];
      
      // Swing high
      if (current.high > prev.high && current.high > next.high) {
        swings.push({
          index: i,
          price: current.high,
          type: 'high'
        });
      }
      
      // Swing low
      if (current.low < prev.low && current.low < next.low) {
        swings.push({
          index: i,
          price: current.low,
          type: 'low'
        });
      }
    }
    
    return swings;
  }

  private validateSwingSequence(swings: { index: number; price: number; type: 'high' | 'low' }[]): boolean {
    if (swings.length < 5) {
      return false;
    }
    
    // verify if the swings are in chronological order
    for (let i = 0; i < swings.length - 1; i++) {
      if (swings[i].index >= swings[i + 1].index) {
        return false;
      }
    }
    
    // verify if the swings alternate correctly (high-low-high-low-high)
    for (let i = 0; i < swings.length - 1; i++) {
      if (swings[i].type === swings[i + 1].type) {
        return false;
      }
    }
    
    return true;
  }

  private validateSwingSequenceIncomplete(swings: { index: number; price: number; type: 'high' | 'low' }[]): boolean {
    if (swings.length < 4) {
      return false;
    }
    
    // verify if the swings are in chronological order
    for (let i = 0; i < swings.length - 1; i++) {
      if (swings[i].index >= swings[i + 1].index) {
        return false;
      }
    }
    
    // verify if the swings alternate correctly (high-low-high-low for XABC)
    for (let i = 0; i < swings.length - 1; i++) {
      if (swings[i].type === swings[i + 1].type) {
        return false;
      }
    }
    
    return true;
  }

  private validatePatternStrength(swingSequence: { index: number; price: number; type: 'high' | 'low' }[]): boolean {
    if (swingSequence.length < 5) return false;
    
    const X = swingSequence[0];
    const A = swingSequence[1];
    const B = swingSequence[2];
    const C = swingSequence[3];
    const D = swingSequence[4];
    
    // calculate the movements
    const XA = Math.abs(A.price - X.price);
    const AB = Math.abs(B.price - A.price);
    const BC = Math.abs(C.price - B.price);
    const CD = Math.abs(D.price - C.price);
    
    // calculate the average price for normalization
    const avgPrice = (X.price + A.price + B.price + C.price + D.price) / 5;
    const minMovement = avgPrice * 0.0001;
    
    // verify if at least 3 of the 4 movements have minimum strength
    const movements = [XA, AB, BC, CD];
    const validMovements = movements.filter(movement => movement >= minMovement).length;
    
    // accept if at least 3 movements are valid
    const isValid = validMovements >= 3;
    
    // alternative validation: verify if the largest movement is significant
    const maxMovement = Math.max(XA, AB, BC, CD);
    const minSignificantMovement = avgPrice * 0.001;
    const hasSignificantMovement = maxMovement >= minSignificantMovement;
    
    // accept if there are at least 3 valid movements OR if there is a significant movement
    return isValid || hasSignificantMovement;
  }

  private calculatePatternConfidence(actual: number[], target: number[]): number {
    let totalError = 0;
    for (let i = 0; i < actual.length; i++) {
      const error = Math.abs(actual[i] - target[i]) / target[i];
      totalError += error;
    }
    
    const averageError = totalError / actual.length;
    
    let confidence = 100;
    if (averageError > this.config.tolerance) {
      confidence = Math.max(0, 100 - ((averageError - this.config.tolerance) / this.config.tolerance) * 50);
    }
    
    return Math.min(100, Math.max(0, confidence));
  }

  private getUniquePatterns(patterns: HarmonicPatternResult[]): HarmonicPatternResult[] {
    const uniquePatterns = new Map<string, HarmonicPatternResult>();
    
    patterns.sort((a, b) => {
      if (a.confidence !== b.confidence) {
        return b.confidence - a.confidence;
      }
      return a.type.localeCompare(b.type);
    });
    
    patterns.forEach(pattern => {
      const key = `${pattern.type}-${pattern.direction}-${pattern.indices.X}-${pattern.indices.A}-${pattern.indices.B}-${pattern.indices.C}-${pattern.indices.D}`;
      if (!uniquePatterns.has(key)) {
        uniquePatterns.set(key, pattern);
      }
    });
    
    return Array.from(uniquePatterns.values());
  }
}

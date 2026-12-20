import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, type Observable } from 'rxjs';
import { SessionService } from '@core/services/state/session';
import { companyResourceUrl, requireCompanyId } from '@services/api/api-url';
import type { DataImportCatalogSnapshot } from '@features/settings/utils/data-import/data-import-catalog.types';

type DataImportUniquenessApiResponse = {
  clientNames: string[];
  clientRfcs: string[];
  operatorNames: string[];
  operatorCurps: string[];
  operatorRfcs: string[];
  operatorLicenses: string[];
  unitPlates: string[];
  unitSerials: string[];
  unitMotors: string[];
  equipmentPlates: string[];
  equipmentSerials: string[];
};

@Injectable({ providedIn: 'root' })
export class DataImportCatalogService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);

  loadSnapshot(): Observable<DataImportCatalogSnapshot> {
    const companyId = requireCompanyId(this.session.companyId());
    return this.http
      .get<DataImportUniquenessApiResponse>(
        companyResourceUrl(companyId, 'data-import/uniqueness-snapshot'),
      )
      .pipe(
        map((raw) => {
          const allPlates = new Set<string>([
            ...raw.unitPlates,
            ...raw.equipmentPlates,
          ]);
          const allSerials = new Set<string>([
            ...raw.unitSerials,
            ...raw.equipmentSerials,
          ]);
          return {
            clientNames: new Set(raw.clientNames),
            clientRfcs: new Set(raw.clientRfcs),
            operatorNames: new Set(raw.operatorNames),
            operatorCurps: new Set(raw.operatorCurps),
            operatorRfcs: new Set(raw.operatorRfcs),
            operatorLicenses: new Set(raw.operatorLicenses),
            unitPlates: new Set(raw.unitPlates),
            unitSerials: new Set(raw.unitSerials),
            unitMotors: new Set(raw.unitMotors),
            equipmentPlates: new Set(raw.equipmentPlates),
            equipmentSerials: new Set(raw.equipmentSerials),
            allPlates,
            allSerials,
          };
        }),
      );
  }
}
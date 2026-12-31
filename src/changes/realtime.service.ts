import { Injectable } from '@nestjs/common';
import { filter, map, Observable, Subject } from 'rxjs';

/**
 * Tells open dashboards that something in their company changed. It carries no data: the dashboard
 * loads what it shows again, through the normal routes and their checks.
 * In memory, so with more than one server instance this needs Redis (or similar) in between.
 */
@Injectable()
export class RealtimeService {
  private readonly changes = new Subject<string>();

  changed(companyId: string): void {
    this.changes.next(companyId);
  }

  of(companyId: string): Observable<void> {
    return this.changes.pipe(
      filter((id) => id === companyId),
      map(() => undefined),
    );
  }
}

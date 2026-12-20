import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { ClientDeliveryRouteTableStatus } from '@features/clients/utils/client-delivery-route-link';

@Component({
  selector: 'app-client-delivery-route-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (status()) {
      @case ('linked') {
        <span class="client-route-status client-route-status--ok">
          <span class="client-route-status__dot" aria-hidden="true"></span>
          Tarifa disponible
        </span>
      }
      @case ('unpriced') {
        <span class="client-route-status client-route-status--pending">
          <span class="client-route-status__dot" aria-hidden="true"></span>
          Sin tarifa
        </span>
      }
      @default {
        <span class="client-route-status client-route-status--empty">—</span>
      }
    }
  `,
  styles: `
    .client-route-status {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font-size: inherit;
      line-height: 1.35;
    }

    .client-route-status__dot {
      width: 0.5rem;
      height: 0.5rem;
      border-radius: 50%;
      flex-shrink: 0;
    }

    .client-route-status--ok .client-route-status__dot {
      background: var(--to-color-success, #16a34a);
    }

    .client-route-status--pending .client-route-status__dot {
      background: var(--to-color-warning, #ea580c);
    }

    .client-route-status--empty {
      color: var(--to-color-text-muted, #6b7280);
    }
  `,
})
export class ClientDeliveryRouteStatusComponent {
  readonly status = input<ClientDeliveryRouteTableStatus>('none');
}
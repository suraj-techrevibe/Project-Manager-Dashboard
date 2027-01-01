import {
    Dialog,
    DialogPanel,
    Transition,
    TransitionChild,
} from '@headlessui/react';
import { PropsWithChildren } from 'react';

export default function Modal({
    children,
    show = false,
    maxWidth = '2xl',
    closeable = true,
    drawer = false,
    onClose = () => {},
}: PropsWithChildren<{
    show: boolean;
    maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
    closeable?: boolean;
    /** Large content: a full-height panel that slides in from the right. */
    drawer?: boolean;
    onClose: CallableFunction;
}>) {
    const close = () => {
        if (closeable) {
            onClose();
        }
    };

    const maxWidthClass = {
        sm: 'sm:max-w-sm',
        md: 'sm:max-w-md',
        lg: 'sm:max-w-lg',
        xl: 'sm:max-w-xl',
        '2xl': 'sm:max-w-2xl',
    }[maxWidth];

    return (
        <Transition show={show} leave="duration-200">
            <Dialog
                as="div"
                data-pm-drawer={drawer || undefined}
                id="modal"
                className={`fixed inset-0 z-50 flex ${drawer ? 'justify-end' : 'items-center justify-center overflow-y-auto p-3'}`}
                onClose={close}
            >
                <TransitionChild
                    enter="ease-out duration-300"
                    enterFrom="opacity-0"
                    enterTo="opacity-100"
                    leave="ease-in duration-200"
                    leaveFrom="opacity-100"
                    leaveTo="opacity-0"
                >
                    <div className="pm-veil absolute inset-0" />
                </TransitionChild>

                <TransitionChild
                    enter="ease-out duration-300"
                    enterFrom={drawer ? '' : 'opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95'}
                    enterTo={drawer ? '' : 'opacity-100 translate-y-0 sm:scale-100'}
                    leave="ease-in duration-200"
                    leaveFrom={drawer ? '' : 'opacity-100 translate-y-0 sm:scale-100'}
                    leaveTo={drawer ? '' : 'opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95'}
                >
                    <DialogPanel
                        className={`pm-glass w-full transform overflow-hidden shadow-2xl transition-all ${drawer ? 'pm-drawer-panel h-dvh sm:max-w-2xl sm:rounded-l-2xl' : `rounded-xl ${maxWidthClass}`}`}
                    >
                        {children}
                    </DialogPanel>
                </TransitionChild>
            </Dialog>
        </Transition>
    );
}
